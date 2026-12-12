import { FIELD_TYPES, KEY_PATTERN, PREFIX_PATTERN, TONES } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { newToken } from '../crypto.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { loadObject, loadObjects } from '../metadata.js';
import { assertUuid, parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };

const optionSchema = z.object({
  value: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(60),
  tone: z.enum(TONES),
});

const fieldInput = z.object({
  key: z.string().regex(KEY_PATTERN, '項目のキーは英小文字で始まる英数字にしてください'),
  label: z.string().trim().min(1).max(60),
  type: z.enum(FIELD_TYPES),
  options: z.array(optionSchema).max(50).optional(),
  relationObject: z.string().max(40).optional(),
});

export const workspaceRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams }>('/members', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select u.id, u.name, u.email, m.role from members m join users u on u.id = m.user_id
      where m.workspace_id = ${workspaceId} order by m.created_at`;
  });

  app.patch<{ Params: WorkspaceParams & { userId: string } }>('/members/:userId', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const { role } = parse(z.object({ role: z.enum(['admin', 'member', 'viewer']) }), request.body);
    const userId = assertUuid(request.params.userId, 'メンバー');
    const [target] = await sql<{ role: string }[]>`select role from members where workspace_id = ${workspaceId} and user_id = ${userId}`;
    if (!target) throw new HttpError(404, 'メンバーが見つかりません');
    if (target.role === 'owner') throw new HttpError(400, '所有者の権限は変えられません');
    await sql`update members set role = ${role} where workspace_id = ${workspaceId} and user_id = ${userId}`;
    return { ok: true };
  });

  app.delete<{ Params: WorkspaceParams & { userId: string } }>('/members/:userId', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const userId = assertUuid(request.params.userId, 'メンバー');
    const [removed] = await sql`delete from members where workspace_id = ${workspaceId} and user_id = ${userId} and role <> 'owner' returning 1`;
    if (!removed) throw new HttpError(400, 'このメンバーは外せません');
    // 外した人のランナーと API トークンも止める
    await sql`delete from runners where workspace_id = ${workspaceId} and owner_user_id = ${userId}`;
    await sql`delete from api_tokens where workspace_id = ${workspaceId} and user_id = ${userId}`;
    return { ok: true };
  });

  app.post<{ Params: WorkspaceParams }>('/invites', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const auth = requireUser(request);
    const { role } = parse(z.object({ role: z.enum(['admin', 'member', 'viewer']).default('member') }), request.body ?? {});
    const { token, hash } = newToken('inv');
    await sql`
      insert into invites (workspace_id, token_hash, role, created_by, expires_at)
      values (${workspaceId}, ${hash}, ${role}, ${auth.userId}, now() + interval '7 days')`;
    return { url: `${env.appUrl}/invite/${token}`, expiresInDays: 7 };
  });

  app.get<{ Params: WorkspaceParams }>('/metadata', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return loadObjects(workspaceId);
  });

  app.post<{ Params: WorkspaceParams }>('/objects', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const body = parse(
      z.object({
        key: z.string().regex(KEY_PATTERN),
        labelSingular: z.string().trim().min(1).max(40),
        labelPlural: z.string().trim().min(1).max(40),
        prefix: z.string().regex(PREFIX_PATTERN, '略号は英大文字 2〜5 字にしてください'),
        icon: z.string().max(40).default('box'),
      }),
      request.body,
    );
    await sql.begin(async (tx) => {
      const [countRow] = await tx<{ count: number }[]>`select count(*)::int as count from object_definitions where workspace_id = ${workspaceId}`;
      const count = countRow?.count ?? 0;
      if (count >= 50) throw new HttpError(400, 'オブジェクトは 50 個までです');
      const [conflict] = await tx`select 1 from object_definitions where workspace_id = ${workspaceId} and (key = ${body.key} or prefix = ${body.prefix})`;
      if (conflict) throw new HttpError(409, '同じキーか略号のオブジェクトがあります');
      await tx`
        insert into object_definitions (workspace_id, key, label_singular, label_plural, prefix, icon, title_field, group_field, is_standard, position)
        values (${workspaceId}, ${body.key}, ${body.labelSingular}, ${body.labelPlural}, ${body.prefix}, ${body.icon}, 'name', null, false, ${count})`;
      await tx`insert into record_counters (workspace_id, object_key) values (${workspaceId}, ${body.key})`;
      await tx`
        insert into field_definitions (workspace_id, object_key, key, label, type, config, required, is_standard, position)
        values (${workspaceId}, ${body.key}, 'name', '名前', 'text', '{}', true, true, 0)`;
    });
    return loadObject(workspaceId, body.key);
  });

  app.post<{ Params: WorkspaceParams & { objectKey: string } }>('/objects/:objectKey/fields', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const object = await loadObject(workspaceId, request.params.objectKey);
    const body = parse(fieldInput, request.body);
    if (object.fields.some((field) => field.key === body.key)) throw new HttpError(409, '同じキーの項目があります');
    if (object.fields.length >= 60) throw new HttpError(400, '項目は 60 個までです');
    const config: Record<string, unknown> = {};
    if (body.type === 'select' || body.type === 'multiSelect') {
      if (!body.options?.length) throw new HttpError(400, '選択肢を 1 つ以上入れてください');
      config.options = body.options;
    }
    if (body.type === 'relation') {
      if (!body.relationObject) throw new HttpError(400, 'つなぐ先のオブジェクトを選んでください');
      await loadObject(workspaceId, body.relationObject);
      config.relationObject = body.relationObject;
    }
    await sql`
      insert into field_definitions (workspace_id, object_key, key, label, type, config, required, is_standard, position)
      values (${workspaceId}, ${object.key}, ${body.key}, ${body.label}, ${body.type}, ${sql.json(config as never)}, false, false, ${object.fields.length})`;
    return loadObject(workspaceId, object.key);
  });

  app.patch<{ Params: WorkspaceParams & { objectKey: string; fieldKey: string } }>('/objects/:objectKey/fields/:fieldKey', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const object = await loadObject(workspaceId, request.params.objectKey);
    const field = object.fields.find((candidate) => candidate.key === request.params.fieldKey);
    if (!field) throw new HttpError(404, '項目が見つかりません');
    const body = parse(z.object({ label: z.string().trim().min(1).max(60).optional(), options: z.array(optionSchema).max(50).optional() }), request.body);
    const config = { ...field.config };
    if (body.options) {
      if (field.type !== 'select' && field.type !== 'multiSelect') throw new HttpError(400, '選択肢のない項目です');
      config.options = body.options;
    }
    await sql`
      update field_definitions set label = ${body.label ?? field.label}, config = ${sql.json(config as never)}
      where workspace_id = ${workspaceId} and object_key = ${object.key} and key = ${field.key}`;
    return loadObject(workspaceId, object.key);
  });

  app.delete<{ Params: WorkspaceParams & { objectKey: string; fieldKey: string } }>('/objects/:objectKey/fields/:fieldKey', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const [removed] = await sql`
      delete from field_definitions
      where workspace_id = ${workspaceId} and object_key = ${request.params.objectKey} and key = ${request.params.fieldKey} and not is_standard
      returning 1`;
    if (!removed) throw new HttpError(400, '標準の項目は消せません');
    return { ok: true };
  });

  app.get<{ Params: WorkspaceParams }>('/api-tokens', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    return sql`
      select id, name, last_used_at, created_at from api_tokens
      where workspace_id = ${workspaceId} and user_id = ${auth.userId} order by created_at desc`;
  });

  app.post<{ Params: WorkspaceParams }>('/api-tokens', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    if (auth.via !== 'session') throw new HttpError(403, 'API トークンはブラウザから作ってください');
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), request.body);
    const { token, hash } = newToken('bench');
    const [row] = await sql<{ id: string }[]>`
      insert into api_tokens (workspace_id, user_id, name, token_hash) values (${workspaceId}, ${auth.userId}, ${name}, ${hash}) returning id`;
    return { id: row!.id, token };
  });

  app.delete<{ Params: WorkspaceParams & { tokenId: string } }>('/api-tokens/:tokenId', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    await sql`delete from api_tokens where id = ${assertUuid(request.params.tokenId, 'トークン')} and workspace_id = ${workspaceId} and user_id = ${auth.userId}`;
    return { ok: true };
  });
};
