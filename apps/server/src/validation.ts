import type { z } from 'zod';
import { HttpError } from './auth.js';

export const parse = <TSchema extends z.ZodType>(schema: TSchema, value: unknown): z.infer<TSchema> => {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    // 項目の名前（where）は訳さず、文だけを訳す
    throw new HttpError(400, issue?.message ?? '入力が正しくありません', undefined, where);
  }
  return result.data;
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const assertUuid = (value: string, what = '記録'): string => {
  if (!UUID.test(value)) throw new HttpError(404, `${what}が見つかりません`);
  return value;
};
