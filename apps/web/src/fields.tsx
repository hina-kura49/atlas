import type { FieldDefinition } from '@bench/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, type RecordList, type RelationTitle } from './api';
import { useObject, useWorkspace } from './context';
import { Avatar, Chip, identifierOf, optionOf, Severity, titleOf } from './ui';

const isEmpty = (value: unknown) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

export const FieldDisplay = ({
  field,
  value,
  relations,
}: {
  field: FieldDefinition;
  value: unknown;
  relations: Record<string, RelationTitle>;
}) => {
  const { members, path } = useWorkspace();
  if (isEmpty(value)) return <span className="faint">—</span>;
  switch (field.type) {
    case 'select':
      return field.key === 'severity' || field.key === 'priority' ? (
        <Severity option={optionOf(field.config.options, value)} />
      ) : (
        <Chip option={optionOf(field.config.options, value)} />
      );
    case 'multiSelect':
      return (
        <>
          {(value as string[]).map((item) => (
            <Chip key={item} option={optionOf(field.config.options, item)} />
          ))}
        </>
      );
    case 'user': {
      const member = members.find((candidate) => candidate.id === value);
      return (
        <span className="row">
          <Avatar member={member} />
          {member?.name ?? '（不明）'}
        </span>
      );
    }
    case 'relation': {
      const target = relations[value as string];
      if (!target) return <span className="faint">（見つかりません）</span>;
      return (
        <Link to={path(`/o/${target.objectKey}/${target.id}`)} onClick={(event) => event.stopPropagation()} className="row">
          <span className="mono faint">{target.identifier}</span>
          <span>{target.title}</span>
        </Link>
      );
    }
    case 'boolean':
      return <span>{value ? 'はい' : 'いいえ'}</span>;
    case 'url':
      return (
        <a href={String(value)} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>
          {String(value)}
        </a>
      );
    default:
      return <span>{String(value)}</span>;
  }
};

const RelationPicker = ({ field, value, onChange }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void }) => {
  const { workspaceId } = useWorkspace();
  const objectKey = field.config.relationObject ?? '';
  const object = useObject(objectKey);
  const list = useQuery({
    queryKey: [workspaceId, 'records', objectKey, ''],
    queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${objectKey}`),
  });
  return (
    <select className="select" autoFocus value={(value as string) ?? ''} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">（なし）</option>
      {list.data?.records.map((record) => (
        <option key={record.id} value={record.id}>
          {identifierOf(object, record)} {titleOf(object, record)}
        </option>
      ))}
    </select>
  );
};

// 一つの項目をその場で編集する。値が決まったら onChange を呼ぶ。
export const FieldEditor = ({ field, value, onChange, onDone }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void; onDone: () => void }) => {
  const { members } = useWorkspace();
  const [draft, setDraft] = useState<string>(value === null || value === undefined ? '' : String(value));
  const commit = (next: unknown) => {
    onChange(next);
    onDone();
  };
  switch (field.type) {
    case 'select':
      return (
        <select className="select" autoFocus value={(value as string) ?? ''} onChange={(event) => commit(event.target.value || null)} onBlur={onDone}>
          <option value="">（なし）</option>
          {field.config.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case 'multiSelect': {
      const selected = new Set((value as string[] | null) ?? []);
      return (
        <div className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
          {field.config.options?.map((option) => (
            <button
              key={option.value}
              type="button"
              className="chip"
              style={{ cursor: 'pointer', opacity: selected.has(option.value) ? 1 : 0.45 }}
              onClick={() => {
                const next = new Set(selected);
                if (next.has(option.value)) next.delete(option.value);
                else next.add(option.value);
                onChange([...next]);
              }}
            >
              <span className={`dot tone-${option.tone}`} />
              {option.label}
            </button>
          ))}
          <button type="button" className="btn btn-ghost" onClick={onDone}>
            閉じる
          </button>
        </div>
      );
    }
    case 'user':
      return (
        <select className="select" autoFocus value={(value as string) ?? ''} onChange={(event) => commit(event.target.value || null)} onBlur={onDone}>
          <option value="">（なし）</option>
          {members.map((member) => (
            <option key={member.id} value={member.id}>
              {member.name}
            </option>
          ))}
        </select>
      );
    case 'relation':
      return <RelationPicker field={field} value={value} onChange={commit} />;
    case 'boolean':
      return <input type="checkbox" autoFocus checked={Boolean(value)} onChange={(event) => commit(event.target.checked)} onBlur={onDone} />;
    case 'date':
      return <input className="input" type="date" autoFocus defaultValue={(value as string) ?? ''} onChange={(event) => onChange(event.target.value || null)} onBlur={onDone} />;
    case 'number':
      return (
        <input
          className="input"
          type="number"
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => commit(draft === '' ? null : Number(draft))}
          onKeyDown={(event) => event.key === 'Enter' && commit(draft === '' ? null : Number(draft))}
        />
      );
    default:
      return (
        <input
          className="input"
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => commit(draft.trim() || null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(draft.trim() || null);
            if (event.key === 'Escape') onDone();
          }}
        />
      );
  }
};

export const PropertyRow = ({
  field,
  value,
  relations,
  editable,
  onChange,
}: {
  field: FieldDefinition;
  value: unknown;
  relations: Record<string, RelationTitle>;
  editable: boolean;
  onChange: (value: unknown) => void;
}) => {
  const [editing, setEditing] = useState(false);
  return (
    <div className="prop">
      <span>{field.label}</span>
      {editing ? (
        <div className="prop-value">
          <FieldEditor field={field} value={value} onChange={onChange} onDone={() => setEditing(false)} />
        </div>
      ) : (
        <div className="prop-value" onClick={() => editable && setEditing(true)} role={editable ? 'button' : undefined}>
          <FieldDisplay field={field} value={value} relations={relations} />
        </div>
      )}
    </div>
  );
};
