import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addComment } from '../activity.js';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { emitEvent } from '../events.js';
import { loadObject, loadObjects } from '../metadata.js';
import { createRecord, deleteRecord, getRecord, updateRecord, type Actor, type RecordRow } from '../records.js';
import { assertUuid, parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };
type RecordParams = WorkspaceParams & { objectKey: string; recordId: string };

export const actorOf = (request: FastifyRequest): Actor => {
  const auth = requireUser(request);
  return { kind: auth.via === 'apiToken' ? 'api' : 'user', userId: auth.userId };
};

const recordColumns = sql`id, workspace_id, object_key, number, data, created_by, created_at, updated_at`;

// 一覧に出す relation の先の名前をまとめて引く
const relationTitles = async (workspaceId: string, records: RecordRow[]) => {
  const objects = await loadObjects(workspaceId);
  const ids = new Set<string>();
  for (const record of records) {
    const object = objects.find((candidate) => candidate.key === record.objectKey);
    for (const field of object?.fields ?? []) {
      const value = record.data[field.key];
      if (field.type === 'relation' && typeof value === 'string') ids.add(value);
    }
  }
  if (ids.size === 0) return {};
  const rows = await sql<RecordRow[]>`
    select ${recordColumns} from records where workspace_id = ${workspaceId} and id = any(${[...ids]}::uuid[]) and deleted_at is null`;
  return Object.fromEntries(
    rows.map((row) => {
      const object = objects.find((candidate) => candidate.key === row.objectKey);
      return [
        row.id,
        {
          id: row.id,
          objectKey: row.objectKey,
          identifier: `${object?.prefix ?? '?'}-${row.number}`,
          title: String(row.data[object?.titleField ?? 'name'] ?? ''),
        },
      ];
    }),
  );
};

const RESERVED_QUERY = new Set(['q', 'limit', 'sort']);

export const recordRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams & { objectKey: string }; Querystring: Record<string, string> }>('/records/:objectKey', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const object = await loadObject(workspaceId, request.params.objectKey);
    const query = request.query;

    // ?status=todo のように項目名で絞る。値は JSON の包含で比べるので、キーも値も SQL に直接は入らない。
    const containment: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(query)) {
      if (RESERVED_QUERY.has(key)) continue;
      const field = object.fields.find((candidate) => candidate.key === key);
      if (!field) throw new HttpError(400, `項目「${key}」はありません`);
      containment[key] = field.type === 'multiSelect' ? [raw] : field.type === 'number' ? Number(raw) : field.type === 'boolean' ? raw === 'true' : raw;
    }
    const search = query.q?.trim();
    const limit = Math.min(Math.max(Number(query.limit ?? 500) || 500, 1), 1000);
    const records = await sql<RecordRow[]>`
      select ${recordColumns} from records
      where workspace_id = ${workspaceId} and object_key = ${object.key} and deleted_at is null
        ${Object.keys(containment).length ? sql`and data @> ${sql.json(containment as never)}` : sql``}
        ${search ? sql`and (data->>${object.titleField}) ilike ${`%${search.replace(/[\\%_]/g, '\\$&')}%`}` : sql``}
      order by ${query.sort === 'number' ? sql`number desc` : sql`updated_at desc`}
      limit ${limit}`;
    return { records, relations: await relationTitles(workspaceId, records) };
  });

  app.post<{ Params: WorkspaceParams & { objectKey: string } }>('/records/:objectKey', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const data = parse(z.record(z.string(), z.unknown()), request.body);
    return createRecord(workspaceId, request.params.objectKey, data, actorOf(request));
  });

  app.get<{ Params: RecordParams }>('/records/:objectKey/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const record = await getRecord(workspaceId, assertUuid(request.params.recordId));
    if (record.objectKey !== request.params.objectKey) throw new HttpError(404, '記録が見つかりません');
    // 逆向きのつながり（この記録を指している記録）も返す
    const backlinks = await sql<RecordRow[]>`
      select ${recordColumns} from records r
      where r.workspace_id = ${workspaceId} and r.deleted_at is null and exists (
        select 1 from field_definitions f
        where f.workspace_id = r.workspace_id and f.object_key = r.object_key and f.type = 'relation'
          and f.config->>'relationObject' = ${record.objectKey} and r.data->>f.key = ${record.id})
      order by r.updated_at desc limit 200`;
    return { record, backlinks, relations: await relationTitles(workspaceId, [record, ...backlinks]) };
  });

  app.patch<{ Params: RecordParams }>('/records/:objectKey/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const recordId = assertUuid(request.params.recordId);
    const current = await getRecord(workspaceId, recordId);
    if (current.objectKey !== request.params.objectKey) throw new HttpError(404, '記録が見つかりません');
    const data = parse(z.record(z.string(), z.unknown()), request.body);
    return updateRecord(workspaceId, recordId, data, actorOf(request));
  });

  app.delete<{ Params: RecordParams }>('/records/:objectKey/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const recordId = assertUuid(request.params.recordId);
    const current = await getRecord(workspaceId, recordId);
    if (current.objectKey !== request.params.objectKey) throw new HttpError(404, '記録が見つかりません');
    await deleteRecord(workspaceId, recordId, actorOf(request));
    return { ok: true };
  });

  app.get<{ Params: WorkspaceParams & { recordId: string } }>('/timeline/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const record = await getRecord(workspaceId, assertUuid(request.params.recordId));
    const [events, comments, files, jobs] = await Promise.all([
      sql`select id, type, actor_kind, actor_user_id, payload, created_at from events
          where record_id = ${record.id} and workspace_id = ${workspaceId} and type <> 'comment.created' order by created_at`,
      sql`select id, author_kind, author_user_id, ai_job_id, body, created_at from comments
          where record_id = ${record.id} and workspace_id = ${workspaceId} order by created_at`,
      sql`select id, name, mime, size, sha256, uploaded_by, created_at from files
          where record_id = ${record.id} and workspace_id = ${workspaceId} order by created_at`,
      sql`select id, provider, used_provider, status, error, requested_by, origin, created_at, finished_at from ai_jobs
          where record_id = ${record.id} and workspace_id = ${workspaceId} order by created_at`,
    ]);
    return { events, comments, files, jobs };
  });

  app.post<{ Params: WorkspaceParams & { recordId: string } }>('/comments/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(20_000) }), request.body);
    const actor = actorOf(request);
    return addComment(workspaceId, assertUuid(request.params.recordId), body, { kind: 'user', userId: actor.userId }, actor);
  });

  app.post<{ Params: WorkspaceParams & { recordId: string } }>('/files/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const actor = actorOf(request);
    const record = await getRecord(workspaceId, assertUuid(request.params.recordId));
    const part = await request.file({ limits: { fileSize: env.maxUploadBytes, files: 1 } });
    if (!part) throw new HttpError(400, 'ファイルがありません');

    const storageKey = randomUUID();
    const directory = path.resolve(env.storageDir, workspaceId);
    await mkdir(directory, { recursive: true });
    const finalPath = path.join(directory, storageKey);
    const temporaryPath = `${finalPath}.part`;
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        hash.update(chunk);
        size += chunk.length;
        callback(null, chunk);
      },
    });
    try {
      await pipeline(part.file, meter, createWriteStream(temporaryPath));
      if (part.file.truncated) throw new HttpError(413, `ファイルは ${Math.floor(env.maxUploadBytes / 1024 / 1024)}MB までです`);
      await rename(temporaryPath, finalPath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
    const name = path.basename(part.filename || 'file').slice(0, 200);
    const sha256 = hash.digest('hex');
    const file = await sql.begin(async (tx) => {
      const [file] = await tx`
        insert into files (workspace_id, record_id, name, mime, size, sha256, storage_key, uploaded_by)
        values (${workspaceId}, ${record.id}, ${name}, ${part.mimetype.slice(0, 120)}, ${size}, ${sha256}, ${storageKey}, ${actor.userId})
        returning id, name, mime, size, sha256, created_at`;
      await emitEvent(tx, { workspaceId, type: 'file.uploaded', objectKey: record.objectKey, recordId: record.id, actor, payload: { fileId: file!.id, name, sha256 } });
      return file;
    });
    return file;
  });

  app.get<{ Params: WorkspaceParams & { fileId: string } }>('/files/download/:fileId', async (request, reply) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const [file] = await sql<{ name: string; storageKey: string; size: number }[]>`
      select name, storage_key, size from files where id = ${assertUuid(request.params.fileId, 'ファイル')} and workspace_id = ${workspaceId}`;
    if (!file) throw new HttpError(404, 'ファイルが見つかりません');
    const filePath = path.resolve(env.storageDir, workspaceId, file.storageKey);
    await stat(filePath);
    // 証拠のファイルは中身を問わず必ずダウンロードさせ、ブラウザで開かせない（HTML や SVG による XSS を防ぐ）
    return reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`)
      .header('x-content-type-options', 'nosniff')
      .send(createReadStream(filePath));
  });
};

