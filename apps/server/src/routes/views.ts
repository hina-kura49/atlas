import { viewInputSchema } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { sql } from '../db.js';
import { loadObject } from '../metadata.js';
import { getRecord } from '../records.js';
import { assertUuid, parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };

export const viewRoutes = async (app: FastifyInstance): Promise<void> => {
  // ---- ビュー（ワークスペースで共有） ----
  app.get<{ Params: WorkspaceParams }>('/views', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`select id, object_key, name, type, config, position, created_by from views where workspace_id = ${workspaceId} order by object_key, position, created_at`;
  });

  app.post<{ Params: WorkspaceParams }>('/views', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    const input = parse(viewInputSchema, request.body);
    await loadObject(workspaceId, input.objectKey);
    const [row] = await sql`
      insert into views (workspace_id, object_key, name, type, config, position, created_by)
      values (${workspaceId}, ${input.objectKey}, ${input.name}, ${input.type}, ${sql.json(input.config as never)},
        (select coalesce(max(position), 0) + 1 from views where workspace_id = ${workspaceId} and object_key = ${input.objectKey}), ${auth.userId})
      returning id, object_key, name, type, config, position`;
    return row;
  });

  app.put<{ Params: WorkspaceParams & { viewId: string } }>('/views/:viewId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const input = parse(viewInputSchema.omit({ objectKey: true }), request.body);
    const [row] = await sql`
      update views set name = ${input.name}, type = ${input.type}, config = ${sql.json(input.config as never)}, updated_at = now()
      where id = ${assertUuid(request.params.viewId, 'ビュー')} and workspace_id = ${workspaceId}
      returning id, object_key, name, type, config, position`;
    if (!row) throw new HttpError(404, 'ビューが見つかりません');
    return row;
  });

  app.delete<{ Params: WorkspaceParams & { viewId: string } }>('/views/:viewId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    await sql`delete from views where id = ${assertUuid(request.params.viewId, 'ビュー')} and workspace_id = ${workspaceId}`;
    return { ok: true };
  });

  // ---- お気に入り（人ごと） ----
  app.get<{ Params: WorkspaceParams }>('/favorites', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const auth = requireUser(request);
    return sql`
      select f.id, f.record_id, f.view_id, r.object_key as record_object_key, r.number as record_number, r.data as record_data,
             v.name as view_name, v.object_key as view_object_key
      from favorites f
        left join records r on r.id = f.record_id and r.deleted_at is null
        left join views v on v.id = f.view_id
      where f.workspace_id = ${workspaceId} and f.user_id = ${auth.userId} and (r.id is not null or v.id is not null)
      order by f.position, f.created_at`;
  });

  app.post<{ Params: WorkspaceParams }>('/favorites', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const auth = requireUser(request);
    const body = parse(z.object({ recordId: z.string().uuid().optional(), viewId: z.string().uuid().optional() }), request.body);
    if (Boolean(body.recordId) === Boolean(body.viewId)) throw new HttpError(400, '記録かビューのどちらかを選んでください');
    if (body.recordId) await getRecord(workspaceId, body.recordId);
    if (body.viewId) {
      const [view] = await sql`select 1 from views where id = ${body.viewId} and workspace_id = ${workspaceId}`;
      if (!view) throw new HttpError(404, 'ビューが見つかりません');
    }
    await sql`
      insert into favorites (workspace_id, user_id, record_id, view_id) values (${workspaceId}, ${auth.userId}, ${body.recordId ?? null}, ${body.viewId ?? null})
      on conflict do nothing`;
    return { ok: true };
  });

  app.delete<{ Params: WorkspaceParams & { favoriteId: string } }>('/favorites/:favoriteId', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const auth = requireUser(request);
    await sql`delete from favorites where id = ${assertUuid(request.params.favoriteId, 'お気に入り')} and workspace_id = ${workspaceId} and user_id = ${auth.userId}`;
    return { ok: true };
  });

  // ---- ノート（どの記録にも付けられる） ----
  app.get<{ Params: WorkspaceParams & { recordId: string } }>('/notes/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const record = await getRecord(workspaceId, assertUuid(request.params.recordId));
    return sql`
      select id, title, body, created_by, created_at, updated_at from notes
      where record_id = ${record.id} and workspace_id = ${workspaceId} order by updated_at desc`;
  });

  const noteInput = z.object({ title: z.string().trim().max(200).default(''), body: z.string().max(200_000).default('') });

  app.post<{ Params: WorkspaceParams & { recordId: string } }>('/notes/:recordId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    const record = await getRecord(workspaceId, assertUuid(request.params.recordId));
    const input = parse(noteInput, request.body);
    const [row] = await sql`
      insert into notes (workspace_id, record_id, title, body, created_by) values (${workspaceId}, ${record.id}, ${input.title}, ${input.body}, ${auth.userId})
      returning id, title, body, created_by, created_at, updated_at`;
    return row;
  });

  app.put<{ Params: WorkspaceParams & { noteId: string } }>('/notes/item/:noteId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const input = parse(noteInput, request.body);
    const [row] = await sql`
      update notes set title = ${input.title}, body = ${input.body}, updated_at = now()
      where id = ${assertUuid(request.params.noteId, 'ノート')} and workspace_id = ${workspaceId}
      returning id, title, body, created_by, created_at, updated_at`;
    if (!row) throw new HttpError(404, 'ノートが見つかりません');
    return row;
  });

  app.delete<{ Params: WorkspaceParams & { noteId: string } }>('/notes/item/:noteId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    await sql`delete from notes where id = ${assertUuid(request.params.noteId, 'ノート')} and workspace_id = ${workspaceId}`;
    return { ok: true };
  });
};
