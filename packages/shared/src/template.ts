// {{record}}・{{record.<項目>}}・{{record.id}} などを置き換える。式は評価しない。
export type TemplateContext = {
  record?: { id: string; identifier: string; objectLabel: string; data: Record<string, unknown> } | null;
  url?: string;
  // 外からの Webhook で受け取った本文
  payload?: unknown;
};

const stringify = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(stringify).join(', ');
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

export const describeRecord = (record: NonNullable<TemplateContext['record']>): string => {
  const lines = [`# ${record.objectLabel} ${record.identifier}`];
  for (const [key, value] of Object.entries(record.data)) {
    const text = stringify(value);
    if (text !== '') lines.push(`- ${key}: ${text}`);
  }
  return lines.join('\n');
};

export const renderTemplate = (template: string, context: TemplateContext): string =>
  template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_whole, path: string) => {
    const record = context.record;
    if (path === 'url') return context.url ?? '';
    if (path === 'payload' || path.startsWith('payload.')) {
      let value: unknown = context.payload;
      for (const key of path.split('.').slice(1)) {
        value = value !== null && typeof value === 'object' && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
      }
      return stringify(value);
    }
    if (!record) return '';
    if (path === 'record') return describeRecord(record);
    if (path === 'record.id') return record.id;
    if (path === 'record.identifier') return record.identifier;
    if (path.startsWith('record.')) return stringify(record.data[path.slice('record.'.length)]);
    return '';
  });
