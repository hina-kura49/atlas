import { rm } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from './auth.js';
import { sql } from './db.js';
import { env } from './env.js';
import { emitEvent } from './events.js';
import { loadObjects } from './metadata.js';
import type { Actor } from './records.js';

// 消した記録はゴミ箱に入れ、この日数たったら完全に消す
export const TRASH_DAYS = 30;

export type TrashItem = {
  id: string;
  objectKey: string;
  identifier: string;
  title: string;
  deletedAt: Date;
  purgeAt: Date;
  deletedBy: string | null;
};

export const listTrash = async (workspaceId: string): Promise<TrashItem[]> => {
  const objects = await loadObjects(workspaceId);
  const rows = await sql<{ id: string; objectKey: string; number: number; data: Record<string, unknown>; deletedAt: Date; deletedBy: string | null }[]>`
    select r.id, r.object_key, r.number, r.data, r.deleted_at,
      (select e.actor_user_id from events e where e.record_id = r.id and e.type = 'record.deleted' order by e.created_at desc limit 1) as deleted_by
    from records r
    where r.workspace_id = ${workspaceId} and r.deleted_at is not null
    order by r.deleted_at desc
    limit 500`;
  return rows.map((row) => {
    const object = objects.find((candidate) => candidate.key === row.objectKey);
    return {
      id: row.id,
      objectKey: row.objectKey,
      identifier: `${object?.prefix ?? '?'}-${row.number}`,
      title: String(row.data[object?.titleField ?? 'name'] ?? ''),
      deletedAt: row.deletedAt,
      purgeAt: new Date(row.deletedAt.getTime() + TRASH_DAYS * 86_400_000),
      deletedBy: row.deletedBy,
    };
  });
};

export const restoreRecord = async (workspaceId: string, recordId: string, actor: Actor): Promise<void> => {
  await sql.begin(async (tx) => {
    const [row] = await tx<{ objectKey: string }[]>`
      update records set deleted_at = null, updated_at = now()
      where id = ${recordId} and workspace_id = ${workspaceId} and deleted_at is not null returning object_key`;
    if (!row) throw new HttpError(404, 'ゴミ箱に見つかりません');
    await emitEvent(tx, { workspaceId, type: 'record.restored', objectKey: row.objectKey, recordId, actor, payload: {} });
  });
};

// 完全に消す。添付のファイルも保存先から消す（記録に付いた出来事・コメント・ファイルの行は外部キーで一緒に消える）
const purge = async (rows: { id: string; workspaceId: string }[]): Promise<number> => {
  if (rows.length === 0) return 0;
  const ids = rows.map((row) => row.id);
  const files = await sql<{ workspaceId: string; storageKey: string }[]>`select workspace_id, storage_key from files where record_id = any(${ids}::uuid[])`;
  const deleted = await sql`delete from records where id = any(${ids}::uuid[]) and deleted_at is not null`;
  for (const file of files) {
    await rm(path.resolve(env.storageDir, file.workspaceId, file.storageKey), { force: true }).catch(() => undefined);
  }
  return deleted.count;
};

export const purgeRecord = async (workspaceId: string, recordId: string): Promise<void> => {
  // ほかのワークスペースの記録を消さないよう、先にこのワークスペースのゴミ箱にあるかを確かめる
  const [row] = await sql<{ id: string; workspaceId: string }[]>`
    select id, workspace_id from records where id = ${recordId} and workspace_id = ${workspaceId} and deleted_at is not null`;
  if (!row) throw new HttpError(404, 'ゴミ箱に見つかりません');
  await purge([row]);
};

export const purgeExpired = async (): Promise<number> => {
  const rows = await sql<{ id: string; workspaceId: string }[]>`
    select id, workspace_id from records
    where deleted_at is not null and deleted_at < now() - make_interval(days => ${TRASH_DAYS})
    limit 1000`;
  return purge(rows);
};
