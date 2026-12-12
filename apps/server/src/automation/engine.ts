import { createHmac } from 'node:crypto';
import {
  renderTemplate,
  type AutomationAction,
  type AutomationTrigger,
  type BenchEvent,
  type Condition,
  type TemplateContext,
} from '@bench/shared';
import { addComment, enqueueAiJob } from '../activity.js';
import { sql } from '../db.js';
import { loadObject } from '../metadata.js';
import { createRecord, deleteRecord, getRecord, identifierOf, updateRecord, type Actor, type RecordRow } from '../records.js';
import { safePost } from '../safeFetch.js';

// 自動化が自動化を呼ぶ連鎖はここで止める
const MAX_DEPTH = 3;

export type AutomationRow = {
  id: string;
  workspaceId: string;
  name: string;
  trigger: AutomationTrigger;
  conditions: Condition[];
  actions: AutomationAction[];
  webhookSecret: string;
  createdBy: string;
};

type TriggerKind = AutomationTrigger['type'];

// 一回の実行に渡る材料
type RunContext = {
  automation: AutomationRow;
  triggerKind: TriggerKind;
  record: RecordRow | null;
  event: BenchEvent | null;
  payload: unknown;
  depth: number;
};

const AUTOMATION_COLUMNS = sql`id, workspace_id, name, trigger, conditions, actions, webhook_secret, created_by`;

const isEmptyValue = (value: unknown): boolean =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

const sameValue = (left: unknown, right: unknown): boolean => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

export const matchesConditions = (conditions: Condition[], data: Record<string, unknown>, payload: BenchEvent['payload']): boolean =>
  conditions.every((condition) => {
    const value = data[condition.field];
    switch (condition.op) {
      case 'eq':
        return Array.isArray(value) ? value.includes(condition.value) : sameValue(value, condition.value);
      case 'neq':
        return Array.isArray(value) ? !value.includes(condition.value) : !sameValue(value, condition.value);
      case 'in':
        return Array.isArray(condition.value) && condition.value.some((candidate) => sameValue(candidate, value));
      case 'isEmpty':
        return isEmptyValue(value);
      case 'isNotEmpty':
        return !isEmptyValue(value);
      case 'changedTo':
        return (payload.changed ?? []).includes(condition.field) && sameValue(payload.after?.[condition.field], condition.value);
    }
  });

export const runAutomationsForEvent = async (eventId: string, depth: number): Promise<void> => {
  if (depth > MAX_DEPTH) return;
  try {
    const [event] = await sql<BenchEvent[]>`
      select id, workspace_id, type, object_key, record_id, actor_kind, actor_user_id, payload, created_at
      from events where id = ${eventId}`;
    if (!event || !event.objectKey) return;
    const automations = await sql<AutomationRow[]>`
      select ${AUTOMATION_COLUMNS} from automations
      where workspace_id = ${event.workspaceId} and enabled and trigger->>'type' = 'event'
        and trigger->>'event' = ${event.type} and trigger->>'objectKey' = ${event.objectKey}`;
    for (const automation of automations) {
      const record = event.recordId && event.type !== 'record.deleted' ? await getRecord(event.workspaceId, event.recordId).catch(() => null) : null;
      const data = record?.data ?? event.payload.before ?? {};
      if (!matchesConditions(automation.conditions, data, event.payload)) continue;
      await execute({ automation, triggerKind: 'event', record, event, payload: null, depth });
    }
  } catch (error) {
    console.error('自動化の実行で失敗', error);
  }
};

// 画面の「この記録で実行」から
export const runManual = async (automation: AutomationRow, record: RecordRow): Promise<{ status: string; detail: string }> => {
  if (!matchesConditions(automation.conditions, record.data, {})) return { status: 'skipped', detail: '条件に合いません' };
  return execute({ automation, triggerKind: 'manual', record, event: null, payload: null, depth: 1 });
};

// 外からの Webhook（CI・診断ツール）から。本文は {{payload.xxx}} で使える。
export const runInbound = async (automation: AutomationRow, payload: unknown): Promise<{ status: string; detail: string }> =>
  execute({ automation, triggerKind: 'webhook', record: null, event: null, payload, depth: 1 });

// 定期の実行。期限の来たものを 1 つずつ取り、他のサーバーと取り合わない。
export const runDueSchedules = async (): Promise<void> => {
  for (;;) {
    const [automation] = await sql<AutomationRow[]>`
      update automations set last_scheduled_at = now()
      where id = (
        select id from automations
        where enabled and trigger->>'type' = 'schedule'
          and (last_scheduled_at is null
               or last_scheduled_at + make_interval(mins => (trigger->>'everyMinutes')::int) <= now())
        order by last_scheduled_at nulls first limit 1 for update skip locked)
      returning ${AUTOMATION_COLUMNS}`;
    if (!automation) return;
    await execute({ automation, triggerKind: 'schedule', record: null, event: null, payload: null, depth: 1 });
  }
};

const execute = async (context: RunContext): Promise<{ status: string; detail: string }> => {
  const { automation } = context;
  // 自動化は作った人の権限で動く。その人が抜けたり閲覧だけになったら止まる。
  const [member] = await sql<{ role: string }[]>`
    select role from members where workspace_id = ${automation.workspaceId} and user_id = ${automation.createdBy}`;
  if (!member || member.role === 'viewer') return recordRun(context, 'skipped', '作成者に権限がありません');

  const actor: Actor = { kind: 'automation', userId: automation.createdBy, depth: context.depth };
  const template = await templateContext(context);
  const done: string[] = [];
  try {
    for (const action of automation.actions) {
      done.push(await runAction(action, context, template, actor));
    }
    return recordRun(context, 'succeeded', done.join(' / '));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return recordRun(context, 'failed', [...done, `失敗: ${message}`].join(' / '));
  }
};

const runAction = async (action: AutomationAction, context: RunContext, template: TemplateContext, actor: Actor): Promise<string> => {
  const { automation, record } = context;
  const workspaceId = automation.workspaceId;
  switch (action.type) {
    case 'setField': {
      if (!record) return '記録がないので項目の変更を飛ばした';
      const value = typeof action.value === 'string' ? renderTemplate(action.value, template) : action.value;
      await updateRecord(workspaceId, record.id, { [action.field]: value }, actor);
      return `${action.field} を変更`;
    }
    case 'createRecord': {
      const data: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(action.data)) {
        data[key] = typeof value === 'string' ? renderTemplate(value, template) || null : value;
      }
      if (action.linkField && record) data[action.linkField] = record.id;
      const created = await createRecord(workspaceId, action.objectKey, data, actor);
      return `${action.objectKey} を作成 (${created.number})`;
    }
    case 'deleteRecord': {
      if (!record) return '記録がないので削除を飛ばした';
      await deleteRecord(workspaceId, record.id, actor);
      return '記録を削除';
    }
    case 'comment': {
      if (!record) return '記録がないのでコメントを飛ばした';
      await addComment(workspaceId, record.id, renderTemplate(action.body, template), { kind: 'automation', userId: null }, actor);
      return 'コメントを追加';
    }
    case 'webhook': {
      const body = JSON.stringify({
        automation: { id: automation.id, name: automation.name },
        trigger: context.triggerKind,
        event: context.event
          ? { id: context.event.id, type: context.event.type, objectKey: context.event.objectKey, recordId: context.event.recordId, payload: context.event.payload, createdAt: context.event.createdAt }
          : null,
        record: record ? { id: record.id, objectKey: record.objectKey, number: record.number, data: record.data } : null,
      });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = createHmac('sha256', automation.webhookSecret).update(`${timestamp}.${body}`).digest('hex');
      const status = await safePost(action.url, body, { 'x-bench-timestamp': timestamp, 'x-bench-signature': `sha256=${signature}` });
      if (status >= 400) throw new Error(`Webhook が ${status} を返した`);
      return `Webhook ${status}`;
    }
    case 'aiJob': {
      const job = await enqueueAiJob(
        workspaceId,
        { recordId: record?.id ?? null, provider: action.provider, prompt: action.prompt.replace(/\{\{\s*payload[^}]*\}\}/g, (token) => renderTemplate(token, template)), writeBack: action.writeBack },
        automation.createdBy,
        'automation',
      );
      return `AI の依頼を登録 (${job.id.slice(0, 8)})`;
    }
  }
};

const templateContext = async (context: RunContext): Promise<TemplateContext> => {
  const record = context.record;
  if (!record) return { payload: context.payload };
  const object = await loadObject(record.workspaceId, record.objectKey);
  return {
    payload: context.payload,
    record: { id: record.id, identifier: identifierOf(object, record), objectLabel: object.labelSingular, data: record.data },
  };
};

const recordRun = async (context: RunContext, status: 'succeeded' | 'failed' | 'skipped', detail: string) => {
  await sql`
    insert into automation_runs (automation_id, event_id, status, detail, trigger_kind, record_id)
    values (${context.automation.id}, ${context.event?.id ?? null}, ${status}, ${detail}, ${context.triggerKind}, ${context.record?.id ?? null})`;
  return { status, detail };
};
