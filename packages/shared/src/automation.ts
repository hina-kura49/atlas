import { z } from 'zod';

// 記録の変化を「出来事」として残し、自動化・Webhook・タイムラインはすべてこれを読む。
export const EVENT_TYPES = ['record.created', 'record.updated', 'record.deleted', 'record.restored', 'comment.created', 'file.uploaded'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const ACTOR_KINDS = ['user', 'api', 'automation'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export type BenchEvent = {
  id: string;
  workspaceId: string;
  type: EventType;
  objectKey: string | null;
  recordId: string | null;
  actorKind: ActorKind;
  actorUserId: string | null;
  payload: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    changed?: string[];
    [key: string]: unknown;
  };
  createdAt: string;
};

export const conditionSchema = z.object({
  field: z.string().min(1).max(40),
  op: z.enum(['eq', 'neq', 'in', 'isEmpty', 'isNotEmpty', 'changedTo']),
  value: z.unknown().optional(),
});
export type Condition = z.infer<typeof conditionSchema>;

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('setField'), field: z.string().min(1).max(40), value: z.unknown() }),
  z.object({
    type: z.literal('createRecord'),
    objectKey: z.string().min(1).max(40),
    // 値の中の {{record.xxx}} は元の記録の値で置き換える
    data: z.record(z.string(), z.unknown()),
    // 作った記録のこの relation 項目に、元の記録をつなぐ
    linkField: z.string().max(40).optional(),
  }),
  z.object({ type: z.literal('comment'), body: z.string().min(1).max(10_000) }),
  z.object({ type: z.literal('webhook'), url: z.string().url().max(2000) }),
  z.object({ type: z.literal('deleteRecord') }),
]);
export type AutomationAction = z.infer<typeof actionSchema>;

// きっかけ。Twenty のワークフローと同じく、出来事・手動・定期・外からの Webhook の 4 つ。
export const triggerSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('event'), event: z.enum(EVENT_TYPES), objectKey: z.string().min(1).max(40) }),
  z.object({ type: z.literal('manual'), objectKey: z.string().min(1).max(40) }),
  z.object({ type: z.literal('schedule'), everyMinutes: z.number().int().min(5).max(60 * 24 * 7) }),
  z.object({ type: z.literal('webhook') }),
]);
export type AutomationTrigger = z.infer<typeof triggerSchema>;

export const automationInputSchema = z.object({
  name: z.string().min(1).max(120),
  enabled: z.boolean().default(true),
  trigger: triggerSchema,
  conditions: z.array(conditionSchema).max(20).default([]),
  actions: z.array(actionSchema).min(1).max(10),
});
export type AutomationInput = z.infer<typeof automationInputSchema>;
