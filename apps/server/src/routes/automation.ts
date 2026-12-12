import { aiJobInputSchema, AI_PROVIDERS, automationInputSchema, type AutomationInput } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { enqueueAiJob } from '../activity.js';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { hashToken, newToken, randomSecret } from '../crypto.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { runInbound, runManual, type AutomationRow } from '../automation/engine.js';
import { loadObject } from '../metadata.js';
import { getRecord } from '../records.js';
import { assertSendableUrl } from '../safeFetch.js';
import { assertUuid, parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };

const RECORD_ACTIONS = new Set(['setField', 'deleteRecord', 'comment']);

// 保存の時点で、項目や宛先が実在するかを確かめる
const checkAutomation = async (workspaceId: string, input: AutomationInput): Promise<void> => {
  const trigger = input.trigger;
  const object = trigger.type === 'event' || trigger.type === 'manual' ? await loadObject(workspaceId, trigger.objectKey) : null;
  const fieldKeys = new Set(object?.fields.map((field) => field.key) ?? []);
  if (!object && input.conditions.length) throw new HttpError(400, '定期と Webhook のきっかけには条件を付けられません');
  for (const condition of input.conditions) {
    if (!fieldKeys.has(condition.field)) throw new HttpError(400, `条件の項目「${condition.field}」はありません`);
  }
  for (const action of input.actions) {
    if (!object && RECORD_ACTIONS.has(action.type)) throw new HttpError(400, 'このきっかけには元の記録がないので、記録を変える動作は使えません');
    if (action.type === 'setField' && !fieldKeys.has(action.field)) throw new HttpError(400, `項目「${action.field}」はありません`);
    if (action.type === 'createRecord') {
      const target = await loadObject(workspaceId, action.objectKey);
      if (action.linkField && !target.fields.some((field) => field.key === action.linkField && field.type === 'relation')) {
        throw new HttpError(400, `「${action.linkField}」はつなぐ項目ではありません`);
      }
    }
    if (action.type === 'webhook') {
      try {
        assertSendableUrl(action.url);
      } catch (error) {
        throw new HttpError(400, (error as Error).message);
      }
    }
  }
};

const loadAutomation = async (workspaceId: string, automationId: string): Promise<AutomationRow> => {
  const [automation] = await sql<AutomationRow[]>`
    select id, workspace_id, name, trigger, conditions, actions, webhook_secret, created_by
    from automations where id = ${assertUuid(automationId, '自動化')} and workspace_id = ${workspaceId}`;
  if (!automation) throw new HttpError(404, '自動化が見つかりません');
  return automation;
};

const inboundUrl = (automationId: string, token: string) => `${env.appUrl}/api/hooks/${automationId}/${token}`;

export const inboundHookRoutes = async (app: FastifyInstance): Promise<void> => {
  // 外の CI や診断ツールから。URL の中のトークンが鍵。
  app.post<{ Params: { automationId: string; token: string } }>('/api/hooks/:automationId/:token', { bodyLimit: 1024 * 1024 }, async (request) => {
    const [automation] = await sql<AutomationRow[]>`
      select id, workspace_id, name, trigger, conditions, actions, webhook_secret, created_by
      from automations
      where id = ${assertUuid(request.params.automationId, '自動化')} and enabled
        and trigger->>'type' = 'webhook' and inbound_token_hash = ${hashToken(request.params.token)}`;
    if (!automation) throw new HttpError(404, '見つかりません');
    return runInbound(automation, request.body ?? null);
  });
};

export const automationRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams }>('/automations', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select a.id, a.name, a.enabled, a.trigger, a.conditions, a.actions, a.created_by, a.created_at, a.updated_at,
        (select json_build_object('status', r.status, 'detail', r.detail, 'createdAt', r.created_at, 'triggerKind', r.trigger_kind)
         from automation_runs r where r.automation_id = a.id order by r.created_at desc limit 1) as last_run
      from automations a where a.workspace_id = ${workspaceId} order by a.created_at`;
  });

  app.post<{ Params: WorkspaceParams }>('/automations', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const auth = requireUser(request);
    const input = parse(automationInputSchema, request.body);
    await checkAutomation(workspaceId, input);
    const inbound = input.trigger.type === 'webhook' ? newToken('hook') : null;
    const [row] = await sql<{ id: string; webhookSecret: string }[]>`
      insert into automations (workspace_id, name, enabled, trigger, conditions, actions, webhook_secret, created_by, inbound_token_hash)
      values (${workspaceId}, ${input.name}, ${input.enabled}, ${sql.json(input.trigger)}, ${sql.json(input.conditions as never)},
              ${sql.json(input.actions as never)}, ${randomSecret()}, ${auth.userId}, ${inbound?.hash ?? null})
      returning id, webhook_secret`;
    // 署名の鍵と受け口の URL は、作ったときに一度だけ見せる
    return { ...row, inboundUrl: inbound ? inboundUrl(row!.id, inbound.token) : null };
  });

  app.put<{ Params: WorkspaceParams & { automationId: string } }>('/automations/:automationId', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const auth = requireUser(request);
    const input = parse(automationInputSchema, request.body);
    await checkAutomation(workspaceId, input);
    const current = await loadAutomation(workspaceId, request.params.automationId);
    if (current.trigger.type !== input.trigger.type && (current.trigger.type === 'webhook' || input.trigger.type === 'webhook')) {
      throw new HttpError(400, 'Webhook のきっかけとほかのきっかけは切り替えられません。作り直してください');
    }
    // 編集した人の権限で動くように作成者を付け替える
    await sql`
      update automations set name = ${input.name}, enabled = ${input.enabled}, trigger = ${sql.json(input.trigger)},
        conditions = ${sql.json(input.conditions as never)}, actions = ${sql.json(input.actions as never)},
        created_by = ${auth.userId}, updated_at = now()
      where id = ${current.id}`;
    return { id: current.id };
  });

  app.delete<{ Params: WorkspaceParams & { automationId: string } }>('/automations/:automationId', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    await sql`delete from automations where id = ${assertUuid(request.params.automationId, '自動化')} and workspace_id = ${workspaceId}`;
    return { ok: true };
  });

  // 記録の画面から手で動かす（Twenty の手動のきっかけ）
  app.post<{ Params: WorkspaceParams & { automationId: string } }>('/automations/:automationId/run', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const { recordId } = parse(z.object({ recordId: z.string().uuid() }), request.body);
    const automation = await loadAutomation(workspaceId, request.params.automationId);
    if (automation.trigger.type !== 'manual') throw new HttpError(400, '手動で動かす自動化ではありません');
    const record = await getRecord(workspaceId, recordId);
    if (record.objectKey !== automation.trigger.objectKey) throw new HttpError(400, 'この種類の記録では動かせません');
    return runManual(automation, record);
  });

  app.get<{ Params: WorkspaceParams & { automationId: string } }>('/automations/:automationId/runs', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select r.id, r.status, r.detail, r.trigger_kind, r.created_at, coalesce(r.record_id, e.record_id) as record_id
      from automation_runs r join automations a on a.id = r.automation_id left join events e on e.id = r.event_id
      where a.id = ${assertUuid(request.params.automationId, '自動化')} and a.workspace_id = ${workspaceId}
      order by r.created_at desc limit 100`;
  });

  // ---- AI の依頼 ----

  app.get<{ Params: WorkspaceParams }>('/ai-jobs', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select j.id, j.record_id, j.provider, j.used_provider, j.status, j.origin, j.error, j.requested_by, j.created_at, j.finished_at,
             u.name as requested_by_name, rn.name as runner_name, r.object_key as record_object_key
      from ai_jobs j join users u on u.id = j.requested_by left join runners rn on rn.id = j.runner_id
        left join records r on r.id = j.record_id and r.workspace_id = j.workspace_id
      where j.workspace_id = ${workspaceId} order by j.created_at desc limit 200`;
  });

  app.get<{ Params: WorkspaceParams & { jobId: string } }>('/ai-jobs/:jobId', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const [job] = await sql`
      select id, record_id, provider, used_provider, status, origin, prompt, result, error, created_at, finished_at
      from ai_jobs where id = ${assertUuid(request.params.jobId, '依頼')} and workspace_id = ${workspaceId}`;
    if (!job) throw new HttpError(404, '依頼が見つかりません');
    return job;
  });

  app.post<{ Params: WorkspaceParams }>('/ai-jobs', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    const input = parse(aiJobInputSchema, request.body);
    return enqueueAiJob(workspaceId, input, auth.userId, auth.via === 'apiToken' ? 'api' : 'user');
  });

  app.post<{ Params: WorkspaceParams & { jobId: string } }>('/ai-jobs/:jobId/cancel', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    const [row] = await sql`
      update ai_jobs set status = 'canceled', finished_at = now()
      where id = ${assertUuid(request.params.jobId, '依頼')} and workspace_id = ${workspaceId}
        and requested_by = ${auth.userId} and status in ('queued', 'running') returning id`;
    if (!row) throw new HttpError(404, '取り消せる依頼がありません');
    return { ok: true };
  });

  // ---- ランナー（各自の Mac で動き、各自のサブスクの CLI で依頼を処理する） ----

  app.get<{ Params: WorkspaceParams }>('/runners', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select r.id, r.name, r.providers, r.last_seen_at, r.created_at, r.owner_user_id, u.name as owner_name
      from runners r join users u on u.id = r.owner_user_id
      where r.workspace_id = ${workspaceId} order by r.created_at`;
  });

  app.post<{ Params: WorkspaceParams }>('/runners', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    const auth = requireUser(request);
    if (auth.via !== 'session') throw new HttpError(403, 'ランナーはブラウザから登録してください');
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), request.body);
    const { token, hash } = newToken('runner');
    const [row] = await sql<{ id: string }[]>`
      insert into runners (workspace_id, owner_user_id, name, token_hash) values (${workspaceId}, ${auth.userId}, ${name}, ${hash}) returning id`;
    return { id: row!.id, token };
  });

  app.delete<{ Params: WorkspaceParams & { runnerId: string } }>('/runners/:runnerId', async (request) => {
    const { workspaceId, role } = requireRole(request, 'member');
    const auth = requireUser(request);
    const isAdmin = role === 'admin' || role === 'owner';
    const [row] = await sql`
      delete from runners where id = ${assertUuid(request.params.runnerId, 'ランナー')} and workspace_id = ${workspaceId}
        ${isAdmin ? sql`` : sql`and owner_user_id = ${auth.userId}`} returning id`;
    if (!row) throw new HttpError(404, 'ランナーが見つかりません');
    return { ok: true };
  });

  app.get('/ai-providers', async () => AI_PROVIDERS);
};
