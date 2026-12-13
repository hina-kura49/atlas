import type { FieldDefinition } from '@bench/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api, type RecordList, type RelationTitle } from './api';
import { useObject, useWorkspace } from './context';
import { t } from './i18n';
import { Avatar, Badge, deviceArt, hasDeviceArt, identifierOf, optionOf, titleOf } from './ui';

const isEmpty = (value: unknown) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

// 選択肢がすべて図版を持つ項目（対象機器の種類など）は、絵で選ぶ
export const isArtField = (field: FieldDefinition): boolean =>
  field.type === 'select' && (field.config.options?.length ?? 0) > 0 && (field.config.options ?? []).every((option) => hasDeviceArt(option.value));

export const FieldDisplay = ({ field, value, relations }: { field: FieldDefinition; value: unknown; relations: Record<string, RelationTitle> }) => {
  const { members, path } = useWorkspace();
  if (isEmpty(value)) return <span className="empty-value">—</span>;
  switch (field.type) {
    case 'select':
      if (isArtField(field)) {
        return (
          <span className="row">
            <img src={deviceArt(value)} alt="" width={28} height={24} style={{ objectFit: 'contain' }} />
            {optionOf(field.config.options, value)?.label}
          </span>
        );
      }
      return <Badge option={optionOf(field.config.options, value)} />;
    case 'multiSelect':
      return (
        <span className="row multi-values" style={{ gap: 4 }}>
          {(value as string[]).map((item) => (
            <Badge key={item} option={optionOf(field.config.options, item)} />
          ))}
        </span>
      );
    case 'user': {
      const member = members.find((candidate) => candidate.id === value);
      return (
        <span className="row">
          <Avatar member={member} />
          {member?.name ?? t('（不明）')}
        </span>
      );
    }
    case 'relation': {
      const target = relations[value as string];
      if (!target) return <span className="empty-value">{t('（見つかりません）')}</span>;
      return (
        <Link to={path(`/o/${target.objectKey}/${target.id}`)} onClick={(event) => event.stopPropagation()} className="rel">
          {target.title}
        </Link>
      );
    }
    case 'boolean':
      return <span>{value ? t('はい') : t('いいえ')}</span>;
    case 'url':
      return (
        <a href={String(value)} target="_blank" rel="noreferrer noopener" className="link" onClick={(event) => event.stopPropagation()}>
          {String(value)}
        </a>
      );
    case 'longText':
      return <span className="muted">{String(value).slice(0, 80)}</span>;
    default:
      return <span>{String(value)}</span>;
  }
};

export const KindPicker = ({ field, value, onChange }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void }) => (
  <div className="kind-grid">
    {field.config.options?.map((option) => (
      <button key={option.value} type="button" className={`kind-option ${value === option.value ? 'selected' : ''}`} onClick={() => onChange(option.value)}>
        <img src={deviceArt(option.value)} alt="" />
        {option.label}
      </button>
    ))}
  </div>
);

const RelationPicker = ({ field, value, onChange, autoFocus }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void; autoFocus: boolean }) => {
  const { workspaceId } = useWorkspace();
  const objectKey = field.config.relationObject ?? '';
  const object = useObject(objectKey);
  const list = useQuery({ queryKey: [workspaceId, 'records', objectKey, 'picker'], queryFn: () => api<RecordList>(`/w/${workspaceId}/records/${objectKey}`) });
  return (
    <select className="select" autoFocus={autoFocus} value={(value as string) ?? ''} onChange={(event) => onChange(event.target.value || null)}>
      <option value="">{t('（なし）')}</option>
      {list.data?.records.map((record) => (
        <option key={record.id} value={record.id}>
          {identifierOf(object, record)} {titleOf(object, record)}
        </option>
      ))}
    </select>
  );
};

export const FieldEditor = ({ field, value, onChange, onDone, autoFocus = true }: { field: FieldDefinition; value: unknown; onChange: (value: unknown) => void; onDone: () => void; autoFocus?: boolean }) => {
  const { members } = useWorkspace();
  const [draft, setDraft] = useState<string>(value === null || value === undefined ? '' : String(value));
  const commit = (next: unknown) => {
    onChange(next);
    onDone();
  };
  switch (field.type) {
    case 'select':
      if (isArtField(field)) return <KindPicker field={field} value={value} onChange={commit} />;
      return (
        <select className="select" autoFocus={autoFocus} value={(value as string) ?? ''} onChange={(event) => commit(event.target.value || null)} onBlur={onDone}>
          <option value="">{t('（なし）')}</option>
          {field.config.options?.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      );
    case 'multiSelect': {
      const selected = new Set((value as string[] | null) ?? []);
      return (
        <div className="stack" style={{ gap: 0, width: '100%' }}>
          {field.config.options?.map((option) => (
            <label key={option.value} className="check-row">
              <input
                type="checkbox"
                checked={selected.has(option.value)}
                onChange={() => {
                  const next = new Set(selected);
                  if (next.has(option.value)) next.delete(option.value);
                  else next.add(option.value);
                  onChange([...next]);
                }}
              />
              {option.label}
            </label>
          ))}
          <button type="button" className="btn btn-ghost" style={{ alignSelf: 'flex-end' }} onClick={onDone}>{t('閉じる')}</button>
        </div>
      );
    }
    case 'user':
      return (
        <select className="select" autoFocus={autoFocus} value={(value as string) ?? ''} onChange={(event) => commit(event.target.value || null)} onBlur={onDone}>
          <option value="">{t('（なし）')}</option>
          {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      );
    case 'relation':
      return <RelationPicker field={field} value={value} onChange={commit} autoFocus={autoFocus} />;
    case 'boolean':
      return <input type="checkbox" autoFocus={autoFocus} checked={Boolean(value)} onChange={(event) => commit(event.target.checked)} onBlur={onDone} />;
    case 'date':
      return <input className="input" type="date" autoFocus={autoFocus} defaultValue={(value as string) ?? ''} onChange={(event) => onChange(event.target.value || null)} onBlur={onDone} />;
    case 'number':
      return (
        <input className="input" type="number" autoFocus={autoFocus} value={draft} onChange={(event) => setDraft(event.target.value)}
          onBlur={() => commit(draft === '' ? null : Number(draft))} onKeyDown={(event) => event.key === 'Enter' && commit(draft === '' ? null : Number(draft))} />
      );
    default:
      return (
        <input className="input" autoFocus={autoFocus} value={draft} onChange={(event) => setDraft(event.target.value)} onBlur={() => commit(draft.trim() || null)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(draft.trim() || null);
            if (event.key === 'Escape') onDone();
          }} />
      );
  }
};

// 右の「詳細」の 1 行。押すとその場で編集する。
export const PropertyRow = ({ field, value, relations, editable, onChange }: { field: FieldDefinition; value: unknown; relations: Record<string, RelationTitle>; editable: boolean; onChange: (value: unknown) => void }) => {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <div className="k">{field.label}</div>
      {editing ? (
        <div className="v" data-field={field.key} style={{ padding: '4px 0', ...(isArtField(field) ? { gridColumn: '1 / -1' } : {}) }}>
          <FieldEditor field={field} value={value} onChange={onChange} onDone={() => setEditing(false)} />
        </div>
      ) : (
        <div className={`v ${editable ? 'editable' : ''}`} data-field={field.key} onClick={() => editable && setEditing(true)} role={editable ? 'button' : undefined}>
          <FieldDisplay field={field} value={value} relations={relations} />
        </div>
      )}
    </>
  );
};
