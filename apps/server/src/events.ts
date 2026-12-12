import type { EventType } from '@bench/shared';
import type { Queryable } from './db.js';
import type { Actor } from './records.js';

export const emitEvent = async (
  db: Queryable,
  event: {
    workspaceId: string;
    type: EventType;
    objectKey: string | null;
    recordId: string | null;
    actor: Actor;
    payload: Record<string, unknown>;
  },
): Promise<string> => {
  const [row] = await db<{ id: string }[]>`
    insert into events (workspace_id, type, object_key, record_id, actor_kind, actor_user_id, payload)
    values (${event.workspaceId}, ${event.type}, ${event.objectKey}, ${event.recordId}, ${event.actor.kind}, ${event.actor.userId},
            ${db.json({ ...event.payload, depth: event.actor.depth ?? 0 } as never)})
    returning id`;
  return row!.id;
};
