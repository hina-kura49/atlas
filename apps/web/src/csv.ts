import type { FieldDefinition, ObjectDefinition } from '@bench/shared';
import type { Member, RecordRow, RelationTitle } from './api';
import { identifierOf, optionOf } from './ui';

export const parseCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((candidate) => candidate.some((value) => value.trim() !== ''));
};

// 表計算ソフトで開いたときに式として動かないよう、先頭の = + - @ は ' を前に付ける
const escapeCell = (value: string): string => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const displayText = (field: FieldDefinition, value: unknown, relations: Record<string, RelationTitle>, members: Member[]): string => {
  if (value === null || value === undefined) return '';
  switch (field.type) {
    case 'select':
      return optionOf(field.config.options, value)?.label ?? String(value);
    case 'multiSelect':
      return (value as string[]).map((item) => optionOf(field.config.options, item)?.label ?? item).join('; ');
    case 'user':
      return members.find((member) => member.id === value)?.email ?? '';
    case 'relation': {
      const target = relations[value as string];
      return target ? `${target.identifier} ${target.title}` : '';
    }
    default:
      return String(value);
  }
};

export const toCsv = (object: ObjectDefinition, records: RecordRow[], relations: Record<string, RelationTitle>, members: Member[]): string => {
  const header = ['ID', ...object.fields.map((field) => field.label), '作成', '更新'];
  const lines = records.map((record) => [
    identifierOf(object, record),
    ...object.fields.map((field) => displayText(field, record.data[field.key], relations, members)),
    record.createdAt,
    record.updatedAt,
  ]);
  return [header, ...lines].map((line) => line.map(escapeCell).join(',')).join('\r\n');
};

export const download = (name: string, content: string, type = 'text/csv;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob(['﻿', content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
};

// 取り込み: 文字の値を項目の型に合わせる。合わないものは理由を返す。
export const coerceImport = (
  field: FieldDefinition,
  raw: string,
  members: Member[],
  relationLookup: Map<string, string>,
): { value?: unknown; error?: string } => {
  const text = raw.trim();
  if (text === '') return { value: null };
  const matchOption = (candidate: string) =>
    field.config.options?.find((option) => option.value.toLowerCase() === candidate.toLowerCase() || option.label === candidate)?.value;
  switch (field.type) {
    case 'number': {
      const number = Number(text.replace(/,/g, ''));
      return Number.isFinite(number) ? { value: number } : { error: `${field.label}: 数ではない` };
    }
    case 'boolean':
      return { value: ['true', 'yes', 'はい', '1', '✓'].includes(text.toLowerCase()) };
    case 'date': {
      const normalized = text.replace(/\//g, '-').slice(0, 10);
      return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? { value: normalized } : { error: `${field.label}: 日付は YYYY-MM-DD` };
    }
    case 'select': {
      const value = matchOption(text);
      return value ? { value } : { error: `${field.label}: 「${text}」は選択肢にない` };
    }
    case 'multiSelect': {
      const parts = text.split(/[;,、]/).map((part) => part.trim()).filter(Boolean);
      const values = parts.map(matchOption);
      return values.every(Boolean) ? { value: values } : { error: `${field.label}: 選択肢にない値がある` };
    }
    case 'user': {
      const member = members.find((candidate) => candidate.email === text || candidate.name === text);
      return member ? { value: member.id } : { error: `${field.label}: メンバー「${text}」がいない` };
    }
    case 'relation': {
      const id = relationLookup.get(text) ?? relationLookup.get(text.split(' ')[0] ?? '');
      return id ? { value: id } : { error: `${field.label}: 「${text}」が見つからない` };
    }
    default:
      return { value: text };
  }
};
