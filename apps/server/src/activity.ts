import { sql } from './db.js';
import { emitEvent } from './events.js';
import { getRecord, type Actor } from './records.js';

export type CommentRow = {
  id: string;
  recordId: string;
  authorKind: 'user' | 'ai' | 'automation';
  authorUserId: string | null;
  body: string;
  createdAt: Date;
};

export const addComment = async (
  workspaceId: string,
  recordId: string,
  body: string,
  author: { kind: CommentRow['authorKind']; userId: string | null },
  actor: Actor,
): Promise<CommentRow> => {
  const { comment, eventId } = await sql.begin(async (tx) => {
    const record = await getRecord(workspaceId, recordId, tx);
    const [comment] = await tx<CommentRow[]>`
      insert into comments (workspace_id, record_id, author_kind, author_user_id, body)
      values (${workspaceId}, ${recordId}, ${author.kind}, ${author.userId}, ${body})
      returning id, record_id, author_kind, author_user_id, body, created_at`;
    const eventId = await emitEvent(tx, {
      workspaceId,
      type: 'comment.created',
      objectKey: record.objectKey,
      recordId,
      actor,
      payload: { commentId: comment!.id, authorKind: author.kind },
    });
    return { comment: comment!, eventId };
  });
  void import('./automation/engine.js').then(({ runAutomationsForEvent }) => runAutomationsForEvent(eventId, (actor.depth ?? 0) + 1));
  return comment;
};
