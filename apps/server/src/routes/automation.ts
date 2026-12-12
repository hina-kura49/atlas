import { automationInputSchema, type AutomationInput } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { hashToken, newToken, randomSecret } from '../crypto.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { runInbound, runManual, type AutomationRow } from '../automation/engine.js';
import { loadObject } from '../metadata.js';
import { requestLang, st } from '../i18n/index.js';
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
    if (!fieldKeys.has(condition.field)) throw new HttpError(400, '条件の項目「{key}」はありません', { key: condition.field });
  }
  for (const action of input.actions) {
    if (!object && RECORD_ACTIONS.has(action.type)) throw new HttpError(400, 'このきっかけには元の記録がないので、記録を変える動作は使えません');
    if (action.type === 'setField' && !fieldKeys.has(action.field)) throw new HttpError(400, '項目「{key}」はありません', { key: action.field });
    if (action.type === 'createRecord') {
      const target = await loadObject(workspaceId, action.objectKey);
      if (action.linkField && !target.fields.some((field) => field.key === action.linkField && field.type === 'relation')) {
        throw new HttpError(400, '「{key}」はつなぐ項目ではありません', { key: action.linkField });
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

const inboundUrl = (automationId: string, token: string) => `${env.appUrl}/api/hooks/${automationId}/${token}`;

// 作る。公開の一覧から入れるときも、ここを通して同じ確かめをする
export const createAutomation = async (workspaceId: string, userId: string, input: AutomationInput) => {
  await checkAutomation(workspaceId, input);
  const inbound = input.trigger.type === 'webhook' ? newToken('hook') : null;
  const [row] = await sql<{ id: string; webhookSecret: string }[]>`
    insert into automations (workspace_id, name, enabled, trigger, conditions, actions, webhook_secret, created_by, inbound_token_hash)
    values (${workspaceId}, ${input.name}, ${input.enabled}, ${sql.json(input.trigger)}, ${sql.json(input.conditions as never)},
            ${sql.json(input.actions as never)}, ${randomSecret()}, ${userId}, ${inbound?.hash ?? null})
    returning id, webhook_secret`;
  // 署名の鍵と受け口の URL は、作ったときに一度だけ見せる
  return { ...row!, inboundUrl: inbound ? inboundUrl(row!.id, inbound.token) : null };
};

export const loadAutomation = async (workspaceId: string, automationId: string): Promise<AutomationRow> => {
  const [automation] = await sql<AutomationRow[]>`
    select id, workspace_id, name, trigger, conditions, actions, webhook_secret, created_by
    from automations where id = ${assertUuid(automationId, '自動化')} and workspace_id = ${workspaceId}`;
  if (!automation) throw new HttpError(404, '自動化が見つかりません');
  return automation;
};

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
    return createAutomation(workspaceId, auth.userId, parse(automationInputSchema, request.body));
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
    const result = await runManual(automation, record);
    // 返すだけの文（条件に合わないとき）は訳す。履歴に残る文はそのまま
    return { ...result, detail: st(requestLang(request), result.detail) };
  });

  app.get<{ Params: WorkspaceParams & { automationId: string } }>('/automations/:automationId/runs', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    return sql`
      select r.id, r.status, r.detail, r.trigger_kind, r.created_at, coalesce(r.record_id, e.record_id) as record_id
      from automation_runs r join automations a on a.id = r.automation_id left join events e on e.id = r.event_id
      where a.id = ${assertUuid(request.params.automationId, '自動化')} and a.workspace_id = ${workspaceId}
      order by r.created_at desc limit 100`;
  });
};
