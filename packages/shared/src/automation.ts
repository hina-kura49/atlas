import { z } from 'zod';

// 記録の変化を「出来事」として残し、自動化・Webhook・タイムラインはすべてこれを読む。
export const EVENT_TYPES = ['record.created', 'record.updated', 'record.deleted', 'comment.created', 'file.uploaded', 'ai.completed'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const ACTOR_KINDS = ['user', 'api', 'automation', 'runner'] as const;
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

export const AI_PROVIDERS = ['claude', 'codex', 'gemini'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const conditionSchema = z.object({
  field: z.string().min(1).max(40),
  op: z.enum(['eq', 'neq', 'in', 'isEmpty', 'isNotEmpty', 'changedTo']),
  value: z.unknown().optional(),
});
export type Condition = z.infer<typeof conditionSchema>;

const writeBackSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('comment') }),
  z.object({ type: z.literal('field'), field: z.string().min(1).max(40) }),
]);
export type AiWriteBack = z.infer<typeof writeBackSchema>;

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
  z.object({
    type: z.literal('aiJob'),
    provider: z.enum([...AI_PROVIDERS, 'any']).default('any'),
    prompt: z.string().min(1).max(20_000),
    writeBack: writeBackSchema.default({ type: 'comment' }),
  }),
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

export const aiJobInputSchema = z.object({
  recordId: z.string().uuid().nullable().default(null),
  provider: z.enum([...AI_PROVIDERS, 'any']).default('any'),
  prompt: z.string().min(1).max(20_000),
  writeBack: writeBackSchema.default({ type: 'comment' }),
});
export type AiJobInput = z.infer<typeof aiJobInputSchema>;

// 記録の画面の「AI に頼む」に並べる定型の依頼
export const AI_PRESETS: { key: string; label: string; objectKey: string; prompt: string }[] = [
  {
    key: 'finding-report',
    label: '報告書向けに書き直す',
    objectKey: 'finding',
    prompt:
      '次の所見を、依頼元に渡す診断報告書の 1 節として日本語で書き直してください。見出しは「概要」「影響」「再現手順」「対策」。事実にない内容は足さず、不明な点は「要確認」と書いてください。\n\n{{record}}',
  },
  {
    key: 'finding-cvss',
    label: 'CVSS v3.1 の案を出す',
    objectKey: 'finding',
    prompt:
      '次の所見について、CVSS v3.1 のベクトルと点数の案を 1 つ出し、各指標をそう選んだ理由を 1 行ずつ日本語で書いてください。判断に足りない情報は挙げてください。\n\n{{record}}',
  },
  {
    key: 'finding-next',
    label: '次に試すことを挙げる',
    objectKey: 'finding',
    prompt:
      'ハードウェアセキュリティの診断者として、次の所見を深めるために次に試すことを、優先度の高い順に 5 つまで日本語で挙げてください。それぞれ、必要な道具と期待する結果を添えてください。\n\n{{record}}',
  },
  {
    key: 'target-plan',
    label: '診断の計画を立てる',
    objectKey: 'target',
    prompt:
      '次の機器のハードウェア診断の計画を日本語で立ててください。攻撃面ごとに、確かめること・道具・かかる時間の目安を表にしてください。\n\n{{record}}',
  },
  {
    key: 'project-summary',
    label: '進み具合をまとめる',
    objectKey: 'project',
    prompt: '次の案件の状況を、依頼元への週次の報告として日本語で 5 行以内にまとめてください。\n\n{{record}}',
  },
  {
    key: 'report-followup',
    label: '催促のメールを下書き',
    objectKey: 'report',
    prompt:
      '次の脆弱性の報告について、報告先に返事を求める丁寧な催促のメールを下書きしてください。報告した日・最後のやりとり・公開の期限に触れ、脆弱性の中身は書かないでください。日本語と英語の両方で。\n\n{{record}}',
  },
  {
    key: 'report-public',
    label: '公開用の説明を下書き',
    objectKey: 'report',
    prompt:
      '次の報告をもとに、修正後に公開する短い説明（3〜5 文）を日本語で下書きしてください。影響・条件・修正した版を書き、悪用の手順や秘密の情報（メモ・相手の番号）は書かないでください。\n\n{{record}}',
  },
];
