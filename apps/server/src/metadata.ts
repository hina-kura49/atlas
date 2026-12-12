import {
  STANDARD_OBJECTS,
  type FieldDefinition,
  type ObjectDefinition,
} from '@bench/shared';
import { HttpError } from './auth.js';
import { sql, type Queryable } from './db.js';

// 標準のオブジェクトと項目を入れる。既にあるものはそのまま（何度流しても同じ）。
// 後から標準に足したオブジェクト・項目も、既にあるワークスペースに入る。
export const seedStandardObjects = async (db: Queryable, workspaceId: string): Promise<void> => {
  for (const [position, object] of STANDARD_OBJECTS.entries()) {
    await db`
      insert into object_definitions (workspace_id, key, label_singular, label_plural, prefix, icon, title_field, group_field, is_standard, position)
      values (${workspaceId}, ${object.key}, ${object.labelSingular}, ${object.labelPlural}, ${object.prefix}, ${object.icon}, ${object.titleField}, ${object.groupField}, true, ${position})
      on conflict do nothing`;
    // 同じキーの独自のオブジェクトがある・略号が重なる、などで入らなかったときは項目を足さない
    const [standard] = await db`select 1 from object_definitions where workspace_id = ${workspaceId} and key = ${object.key} and is_standard`;
    if (!standard) continue;
    await db`insert into record_counters (workspace_id, object_key) values (${workspaceId}, ${object.key}) on conflict do nothing`;
    for (const [fieldPosition, field] of object.fields.entries()) {
      await db`
        insert into field_definitions (workspace_id, object_key, key, label, type, config, required, is_standard, position)
        values (${workspaceId}, ${object.key}, ${field.key}, ${field.label}, ${field.type}, ${db.json(field.config)}, ${field.required}, true, ${fieldPosition})
        on conflict do nothing`;
    }
  }
};

export const syncStandardObjects = async (): Promise<void> => {
  const workspaces = await sql<{ id: string }[]>`select id from workspaces`;
  for (const workspace of workspaces) await sql.begin((tx) => seedStandardObjects(tx, workspace.id));
};

export const loadObjects = async (workspaceId: string, db: Queryable = sql): Promise<ObjectDefinition[]> => {
  const objects = await db<Omit<ObjectDefinition, 'fields'>[]>`
    select key, label_singular, label_plural, prefix, icon, title_field, group_field, is_standard, position
    from object_definitions where workspace_id = ${workspaceId} order by position`;
  const fields = await db<(FieldDefinition & { objectKey: string })[]>`
    select object_key, key, label, type, config, required, is_standard, position
    from field_definitions where workspace_id = ${workspaceId} order by position`;
  return objects.map((object) => ({
    ...object,
    fields: fields.filter((field) => field.objectKey === object.key).map(({ objectKey: _objectKey, ...field }) => field),
  }));
};

export const loadObject = async (workspaceId: string, objectKey: string, db: Queryable = sql): Promise<ObjectDefinition> => {
  const object = (await loadObjects(workspaceId, db)).find((candidate) => candidate.key === objectKey);
  if (!object) throw new HttpError(404, 'オブジェクトが見つかりません');
  return object;
};

const isEmpty = (value: unknown): boolean =>
  value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 入ってきた値を項目の型に合わせて確かめる。relation と user は同じワークスペースの中だけを指せる。
export const validateRecordData = async (
  db: Queryable,
  workspaceId: string,
  object: ObjectDefinition,
  input: Record<string, unknown>,
  mode: 'create' | 'update',
): Promise<Record<string, unknown>> => {
  const output: Record<string, unknown> = {};
  const fieldsByKey = new Map(object.fields.map((field) => [field.key, field]));

  for (const key of Object.keys(input)) {
    if (!fieldsByKey.has(key)) throw new HttpError(400, '項目「{key}」はありません', { key });
  }

  for (const field of object.fields) {
    const present = Object.hasOwn(input, field.key);
    if (!present) {
      if (mode === 'create' && field.required) throw new HttpError(400, '「{label}」は必須です', { label: field.label });
      continue;
    }
    const value = input[field.key];
    if (isEmpty(value)) {
      if (field.required) throw new HttpError(400, '「{label}」は必須です', { label: field.label });
      output[field.key] = null;
      continue;
    }
    output[field.key] = await coerce(db, workspaceId, field, value);
  }
  return output;
};

const fail = (field: FieldDefinition): never => {
  throw new HttpError(400, '「{label}」の値が正しくありません', { label: field.label });
};

const coerce = async (db: Queryable, workspaceId: string, field: FieldDefinition, value: unknown): Promise<unknown> => {
  switch (field.type) {
    case 'text':
      if (typeof value !== 'string' || value.length > 500) fail(field);
      return (value as string).trim();
    case 'longText':
      if (typeof value !== 'string' || value.length > 100_000) fail(field);
      return value;
    case 'url': {
      if (typeof value !== 'string' || value.length > 2000) fail(field);
      const url = URL.parse(value as string);
      // javascript: などを画面のリンクにしない
      if (!url || !['http:', 'https:'].includes(url.protocol)) fail(field);
      return value;
    }
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(field);
      return value;
    case 'boolean':
      if (typeof value !== 'boolean') fail(field);
      return value;
    case 'date':
      if (typeof value !== 'string' || !DATE_PATTERN.test(value)) fail(field);
      return value;
    case 'select': {
      const allowed = new Set((field.config.options ?? []).map((option) => option.value));
      if (typeof value !== 'string' || !allowed.has(value)) fail(field);
      return value;
    }
    case 'multiSelect': {
      const allowed = new Set((field.config.options ?? []).map((option) => option.value));
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !allowed.has(item))) fail(field);
      return [...new Set(value as string[])];
    }
    case 'user': {
      if (typeof value !== 'string' || !UUID_PATTERN.test(value)) fail(field);
      const [row] = await db`select 1 from members where workspace_id = ${workspaceId} and user_id = ${value as string}`;
      if (!row) fail(field);
      return value;
    }
    case 'relation': {
      if (typeof value !== 'string' || !UUID_PATTERN.test(value)) fail(field);
      const [row] = await db`
        select 1 from records
        where id = ${value as string} and workspace_id = ${workspaceId}
          and object_key = ${field.config.relationObject ?? ''} and deleted_at is null`;
      if (!row) fail(field);
      return value;
    }
  }
};
