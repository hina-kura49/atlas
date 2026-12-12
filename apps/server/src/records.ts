import type { ActorKind, ObjectDefinition } from '@bench/shared';
import { HttpError } from './auth.js';
import { sql, type Queryable } from './db.js';
import { addDays, DISCLOSURE_DAYS } from '@bench/shared';
import { emitEvent } from './events.js';
import { loadObject, validateRecordData } from './metadata.js';

export type RecordRow = {
  id: string;
  workspaceId: string;
  objectKey: string;
  number: number;
  data: Record<string, unknown>;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type Actor = { kind: ActorKind; userId: string | null; depth?: number };

export const identifierOf = (object: ObjectDefinition, record: Pick<RecordRow, 'number'>): string => `${object.prefix}-${record.number}`;

export const getRecord = async (workspaceId: string, recordId: string, db: Queryable = sql): Promise<RecordRow> => {
  const [record] = await db<RecordRow[]>`
    select id, workspace_id, object_key, number, data, created_by, created_at, updated_at
    from records where id = ${recordId} and workspace_id = ${workspaceId} and deleted_at is null`;
  if (!record) throw new HttpError(404, '記録が見つかりません');
  return record;
};

// 報告: 報告した日が入ったとき、公開の期限（90 日後）と最後のやりとりが空なら埋める
const deriveFields = (objectKey: string, current: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> => {
  if (objectKey !== 'report') return patch;
  const merged = { ...current, ...patch };
  const next = { ...patch };
  if (typeof merged.reportedAt === 'string' && 'reportedAt' in patch) {
    if (!merged.deadline) next.deadline = addDays(merged.reportedAt, DISCLOSURE_DAYS);
    // 最後のやりとりが空なら、報告した日から数える（「返事が 30 日以上ない」の基準）
    if (!merged.lastReplyAt) next.lastReplyAt = merged.reportedAt;
  }
  return next;
};

export const createRecord = async (
  workspaceId: string,
  objectKey: string,
  input: Record<string, unknown>,
  actor: Actor,
): Promise<RecordRow> => {
  const { record, eventId } = await sql.begin(async (tx) => {
    const object = await loadObject(workspaceId, objectKey, tx);
    const data = deriveFields(objectKey, {}, await validateRecordData(tx, workspaceId, object, input, 'create'));
    const [counter] = await tx<{ value: number }[]>`
      update record_counters set value = value + 1
      where workspace_id = ${workspaceId} and object_key = ${objectKey} returning value`;
    const [created] = await tx<RecordRow[]>`
      insert into records (workspace_id, object_key, number, data, created_by)
      values (${workspaceId}, ${objectKey}, ${counter!.value}, ${tx.json(data as never)}, ${actor.userId})
      returning id, workspace_id, object_key, number, data, created_by, created_at, updated_at`;
    const eventId = await emitEvent(tx, {
      workspaceId,
      type: 'record.created',
      objectKey,
      recordId: created!.id,
      actor,
      payload: { after: data },
    });
    return { record: created!, eventId };
  });
  queueAutomations(eventId, actor);
  return record;
};

export const updateRecord = async (
  workspaceId: string,
  recordId: string,
  input: Record<string, unknown>,
  actor: Actor,
): Promise<RecordRow> => {
  const result = await sql.begin(async (tx) => {
    const [current] = await tx<RecordRow[]>`
      select id, workspace_id, object_key, number, data, created_by, created_at, updated_at
      from records where id = ${recordId} and workspace_id = ${workspaceId} and deleted_at is null for update`;
    if (!current) throw new HttpError(404, '記録が見つかりません');
    const object = await loadObject(workspaceId, current.objectKey, tx);
    const patch = deriveFields(current.objectKey, current.data, await validateRecordData(tx, workspaceId, object, input, 'update'));
    const changed = Object.keys(patch).filter((key) => JSON.stringify(current.data[key] ?? null) !== JSON.stringify(patch[key] ?? null));
    if (changed.length === 0) return { record: current, eventId: null };

    const before = Object.fromEntries(changed.map((key) => [key, current.data[key] ?? null]));
    const after = Object.fromEntries(changed.map((key) => [key, patch[key] ?? null]));
    const [updated] = await tx<RecordRow[]>`
      update records set data = data || ${tx.json(after as never)}, updated_at = now()
      where id = ${recordId} returning id, workspace_id, object_key, number, data, created_by, created_at, updated_at`;
    const eventId = await emitEvent(tx, {
      workspaceId,
      type: 'record.updated',
      objectKey: current.objectKey,
      recordId,
      actor,
      payload: { before, after, changed },
    });
    return { record: updated!, eventId };
  });
  if (result.eventId) queueAutomations(result.eventId, actor);
  return result.record;
};

export const deleteRecord = async (workspaceId: string, recordId: string, actor: Actor): Promise<void> => {
  const eventId = await sql.begin(async (tx) => {
    const [row] = await tx<{ objectKey: string }[]>`
      update records set deleted_at = now()
      where id = ${recordId} and workspace_id = ${workspaceId} and deleted_at is null returning object_key`;
    if (!row) throw new HttpError(404, '記録が見つかりません');
    return emitEvent(tx, { workspaceId, type: 'record.deleted', objectKey: row.objectKey, recordId, actor, payload: {} });
  });
  queueAutomations(eventId, actor);
};

// 循環を避けるため import を遅らせる
const queueAutomations = (eventId: string, actor: Actor): void => {
  void import('./automation/engine.js').then(({ runAutomationsForEvent }) => runAutomationsForEvent(eventId, (actor.depth ?? 0) + 1));
};
