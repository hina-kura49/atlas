import type { Lang } from '@bench/shared';
import { getLang, t } from './i18n';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Options = { method?: string; body?: unknown; form?: FormData };

export const api = async <TResult = unknown>(path: string, options: Options = {}): Promise<TResult> => {
  const headers: Record<string, string> = { 'x-bench-csrf': '1', 'x-bench-lang': getLang() };
  let body: BodyInit | undefined;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`/api${path}`, {
    method: options.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    credentials: 'same-origin',
  });
  if (response.status === 204) return undefined as TResult;
  const text = await response.text();
  const data = text ? JSON.parse(text) : undefined;
  if (!response.ok) throw new ApiError(response.status, data?.error ?? t('エラー {status}', { status: response.status }));
  return data as TResult;
};

export type WorkspaceSummary = { id: string; name: string; role: Role; icon: string | null; color: string | null };
export type Me = { user: { id: string; email: string; name: string; avatar: string | null; locale: Lang | null }; workspaces: WorkspaceSummary[]; operator?: boolean };
export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type Member = { id: string; name: string; email: string; role: Role; avatar?: string | null };
export type RecordRow = {
  id: string;
  objectKey: string;
  number: number;
  data: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};
export type RelationTitle = { id: string; objectKey: string; identifier: string; title: string };
export type RecordList = { records: RecordRow[]; relations: Record<string, RelationTitle> };
