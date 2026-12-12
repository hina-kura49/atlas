import { createHmac } from 'node:crypto';
import {
  renderTemplate,
  type AutomationAction,
  type BenchEvent,
  type Condition,
} from '@bench/shared';
import { addComment, enqueueAiJob } from '../activity.js';
import { sql } from '../db.js';
import { loadObject } from '../metadata.js';
import { createRecord, getRecord, identifierOf, updateRecord, type Actor, type RecordRow } from '../records.js';
import { safePost } from '../safeFetch.js';

// 自動化が自動化を呼ぶ連鎖はここで止める
const MAX_DEPTH = 3;

type AutomationRow = {
  id: string;
  workspaceId: string;
  name: string;
  conditions: Condition[];
  actions: AutomationAction[];
  webhookSecret: string;
  createdBy: string;
};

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
      select id, workspace_id, name, conditions, actions, webhook_secret, created_by
      from automations
      where workspace_id = ${event.workspaceId} and enabled
        and trigger->>'event' = ${event.type} and trigger->>'objectKey' = ${event.objectKey}`;
    for (const automation of automations) {
      await runOne(automation, event, depth);
    }
  } catch (error) {
    console.error('自動化の実行で失敗', error);
  }
};

const runOne = async (automation: AutomationRow, event: BenchEvent, depth: number): Promise<void> => {
  const record = event.recordId && event.type !== 'record.deleted' ? await getRecord(event.workspaceId, event.recordId).catch(() => null) : null;
  const data = record?.data ?? event.payload.before ?? {};
  if (!matchesConditions(automation.conditions, data, event.payload)) return;

  // 自動化は作った人の権限で動く。その人が抜けたり閲覧だけになったら止まる。
  const [member] = await sql<{ role: string }[]>`
    select role from members where workspace_id = ${automation.workspaceId} and user_id = ${automation.createdBy}`;
  if (!member || member.role === 'viewer') {
    await recordRun(automation.id, event.id, 'skipped', '作成者に権限がありません');
    return;
  }

  const actor: Actor = { kind: 'automation', userId: automation.createdBy, depth };
  const done: string[] = [];
  try {
    for (const action of automation.actions) {
      done.push(await runAction(action, automation, event, record, actor));
    }
    await recordRun(automation.id, event.id, 'succeeded', done.join(' / '));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRun(automation.id, event.id, 'failed', [...done, `失敗: ${message}`].join(' / '));
  }
};

const runAction = async (
  action: AutomationAction,
  automation: AutomationRow,
  event: BenchEvent,
  record: RecordRow | null,
  actor: Actor,
): Promise<string> => {
  const context = record ? await templateContext(record) : {};
  switch (action.type) {
    case 'setField': {
      if (!record) return '記録がないので項目の変更を飛ばした';
      await updateRecord(event.workspaceId, record.id, { [action.field]: action.value }, actor);
      return `${action.field} を変更`;
    }
    case 'createRecord': {
      const data: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(action.data)) {
        data[key] = typeof value === 'string' ? renderTemplate(value, context) : value;
      }
      if (action.linkField && record) data[action.linkField] = record.id;
      const created = await createRecord(event.workspaceId, action.objectKey, data, actor);
      return `${action.objectKey} を作成 (${created.number})`;
    }
    case 'comment': {
      if (!record) return '記録がないのでコメントを飛ばした';
      await addComment(event.workspaceId, record.id, renderTemplate(action.body, context), { kind: 'automation', userId: null }, actor);
      return 'コメントを追加';
    }
    case 'webhook': {
      const body = JSON.stringify({
        automation: { id: automation.id, name: automation.name },
        event: { id: event.id, type: event.type, objectKey: event.objectKey, recordId: event.recordId, payload: event.payload, createdAt: event.createdAt },
        record: record ? { id: record.id, number: record.number, data: record.data } : null,
      });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = createHmac('sha256', automation.webhookSecret).update(`${timestamp}.${body}`).digest('hex');
      const status = await safePost(action.url, body, { 'x-bench-timestamp': timestamp, 'x-bench-signature': `sha256=${signature}` });
      if (status >= 400) throw new Error(`Webhook が ${status} を返した`);
      return `Webhook ${status}`;
    }
    case 'aiJob': {
      const job = await enqueueAiJob(
        event.workspaceId,
        { recordId: record?.id ?? null, provider: action.provider, prompt: action.prompt, writeBack: action.writeBack },
        automation.createdBy,
        'automation',
      );
      return `AI の依頼を登録 (${job.id.slice(0, 8)})`;
    }
  }
};

const templateContext = async (record: RecordRow) => {
  const object = await loadObject(record.workspaceId, record.objectKey);
  return { record: { id: record.id, identifier: identifierOf(object, record), objectLabel: object.labelSingular, data: record.data } };
};

const recordRun = async (automationId: string, eventId: string, status: 'succeeded' | 'failed' | 'skipped', detail: string) => {
  await sql`insert into automation_runs (automation_id, event_id, status, detail) values (${automationId}, ${eventId}, ${status}, ${detail})`;
};
