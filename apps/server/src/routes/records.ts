import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { filterSchema, sortSchema, type FieldDefinition, type ObjectDefinition, type ViewFilter, type ViewSort } from '@bench/shared';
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

const RESERVED_QUERY = new Set(['q', 'limit', 'sort', 'filter', 'deleted']);

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

// 値を項目の型に合わせる（URL から来た文字の値も比べられるように）
const typed = (field: FieldDefinition, value: unknown): unknown => {
  if (field.type === 'number') return typeof value === 'number' ? value : Number(value);
  if (field.type === 'boolean') return value === true || value === 'true';
  return value;
};

// 絞り込みを SQL にする。項目のキーは定義と照合し、値はすべて引数として渡す。
const filterSql = (object: ObjectDefinition, filter: ViewFilter) => {
  const field = object.fields.find((candidate) => candidate.key === filter.field);
  if (!field) throw new HttpError(400, `項目「${filter.field}」はありません`);
  const key = field.key;
  const text = sql`(data->>${key})`;
  const empty = sql`(data->${key} is null or data->${key} = 'null'::jsonb or data->>${key} = '' or data->${key} = '[]'::jsonb)`;
  const contains = (value: unknown) => sql`data @> ${sql.json({ [key]: field.type === 'multiSelect' ? [value] : typed(field, value) } as never)}`;
  switch (filter.op) {
    case 'eq':
      return contains(filter.value);
    case 'neq':
      return sql`not ${contains(filter.value)}`;
    case 'in': {
      const values = (Array.isArray(filter.value) ? filter.value : [filter.value]).map(String);
      return field.type === 'multiSelect' ? sql`(data->${key}) ?| ${values}` : sql`${text} = any(${values})`;
    }
    case 'contains':
      return sql`${text} ilike ${`%${escapeLike(String(filter.value ?? ''))}%`}`;
    case 'isEmpty':
      return empty;
    case 'isNotEmpty':
      return sql`not ${empty}`;
    case 'gte':
    case 'lte': {
      const left = field.type === 'number' ? sql`(data->>${key})::numeric` : text;
      const right = field.type === 'number' ? Number(filter.value) : String(filter.value ?? '');
      return filter.op === 'gte' ? sql`${left} >= ${right}` : sql`${left} <= ${right}`;
    }
  }
};

// select の項目は、選択肢の並び（深刻度なら Critical が先）で並べる
const sortSql = (object: ObjectDefinition, sort: ViewSort) => {
  const field = object.fields.find((candidate) => candidate.key === sort.field);
  if (!field) throw new HttpError(400, `項目「${sort.field}」はありません`);
  const direction = sort.direction === 'asc' ? sql`asc` : sql`desc`;
  if (field.type === 'number') return sql`(data->>${field.key})::numeric ${direction} nulls last`;
  if (field.type === 'select') {
    const order = (field.config.options ?? []).map((option) => option.value);
    return sql`array_position(${order}::text[], data->>${field.key}) ${direction} nulls last`;
  }
  return sql`(data->>${field.key}) ${direction} nulls last`;
};

export const recordRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams & { objectKey: string }; Querystring: Record<string, string> }>('/records/:objectKey', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const object = await loadObject(workspaceId, request.params.objectKey);
    const query = request.query;

    // ?status=todo のように項目名で絞る（API 向けの簡単な形）
    const filters: ViewFilter[] = [];
    for (const [key, raw] of Object.entries(query)) {
      if (RESERVED_QUERY.has(key)) continue;
      filters.push({ field: key, op: 'eq', value: raw });
    }
    if (query.filter) filters.push(...parse(z.array(filterSchema).max(20), JSON.parse(query.filter)));
    const sorts = query.sort && query.sort.startsWith('[') ? parse(z.array(sortSchema).max(3), JSON.parse(query.sort)) : [];
    const search = query.q?.trim();
    const limit = Math.min(Math.max(Number(query.limit ?? 1000) || 1000, 1), 2000);
    const deleted = query.deleted === '1';

    const records = await sql<RecordRow[]>`
      select ${recordColumns} from records
      where workspace_id = ${workspaceId} and object_key = ${object.key}
        and ${deleted ? sql`deleted_at is not null` : sql`deleted_at is null`}
        ${filters.length ? filters.map((filter) => sql`and ${filterSql(object, filter)}`) : sql``}
        ${search ? sql`and (data->>${object.titleField}) ilike ${`%${escapeLike(search)}%`}` : sql``}
      order by ${sorts.length ? sorts.map((sort, index) => sql`${index ? sql`,` : sql``} ${sortSql(object, sort)}`) : query.sort === 'number' ? sql`number desc` : deleted ? sql`deleted_at desc` : sql`updated_at desc`}
      limit ${limit}`;
    return { records, relations: await relationTitles(workspaceId, records) };
  });

  app.post<{ Params: WorkspaceParams & { objectKey: string } }>('/records/:objectKey/bulk', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const { records } = parse(z.object({ records: z.array(z.record(z.string(), z.unknown())).min(1).max(500) }), request.body);
    const actor = actorOf(request);
    const results: { row: number; id?: string; error?: string }[] = [];
    for (const [row, data] of records.entries()) {
      try {
        const created = await createRecord(workspaceId, request.params.objectKey, data, actor);
        results.push({ row, id: created.id });
      } catch (error) {
        results.push({ row, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return { created: results.filter((result) => result.id).length, results };
  });

  app.post<{ Params: RecordParams }>('/records/:objectKey/:recordId/restore', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const recordId = assertUuid(request.params.recordId);
    const actor = actorOf(request);
    await sql.begin(async (tx) => {
      const [row] = await tx`
        update records set deleted_at = null, updated_at = now()
        where id = ${recordId} and workspace_id = ${workspaceId} and object_key = ${request.params.objectKey} and deleted_at is not null
        returning id`;
      if (!row) throw new HttpError(404, 'ごみ箱に見つかりません');
      await emitEvent(tx, { workspaceId, type: 'record.updated', objectKey: request.params.objectKey, recordId, actor, payload: { restored: true, changed: [] } });
    });
    return { ok: true };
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

