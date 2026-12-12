import { z } from 'zod';

// Twenty のビューにならい、絞り込み・並び・見せる項目・まとめる項目を保存する
export const FILTER_OPS = ['eq', 'neq', 'in', 'contains', 'isEmpty', 'isNotEmpty', 'gte', 'lte'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export const filterSchema = z.object({
  field: z.string().min(1).max(40),
  op: z.enum(FILTER_OPS),
  value: z.unknown().optional(),
});
export type ViewFilter = z.infer<typeof filterSchema>;

export const sortSchema = z.object({ field: z.string().min(1).max(40), direction: z.enum(['asc', 'desc']) });
export type ViewSort = z.infer<typeof sortSchema>;

export const viewConfigSchema = z.object({
  filters: z.array(filterSchema).max(20).default([]),
  sorts: z.array(sortSchema).max(3).default([]),
  fields: z.array(z.string().max(40)).max(60).default([]),
  groupField: z.string().max(40).nullable().default(null),
});
export type ViewConfig = z.infer<typeof viewConfigSchema>;

export const viewInputSchema = z.object({
  objectKey: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  type: z.enum(['table', 'board']),
  config: viewConfigSchema,
});

export const FILTER_OP_LABELS: Record<FilterOp, string> = {
  eq: 'が次と同じ',
  neq: 'が次と違う',
  in: 'が次のどれか',
  contains: 'が次を含む',
  isEmpty: 'が空',
  isNotEmpty: 'が空でない',
  gte: 'が次以上',
  lte: 'が次以下',
};
