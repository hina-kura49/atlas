import type { FieldDefinition, ObjectDefinition } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Columns3, List, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, ApiError, type RecordList as RecordListData, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { FieldDisplay, FieldEditor } from '../fields';
import { Avatar, deviceArt, Empty, identifierOf, Modal, OBJECT_ART, objectIcon, optionOf, Severity, shortDate, titleOf } from '../ui';

// 一覧の行の右に出す項目。種類ごとに、診断で一目で見たいものを選ぶ。
const ROW_FIELDS: Record<string, string[]> = {
  project: ['client', 'endDate', 'lead'],
  target: ['interfaces', 'firmwareVersion', 'project'],
  finding: ['surface', 'target', 'owner'],
  task: ['project', 'dueDate', 'assignee'],
};
const LEAD_FIELDS: Record<string, string> = { finding: 'severity', task: 'priority' };

export const useRecords = (objectKey: string, search = '') => {
  const { workspaceId } = useWorkspace();
  return useQuery({
    queryKey: [workspaceId, 'records', objectKey, search],
    queryFn: () => api<RecordListData>(`/w/${workspaceId}/records/${objectKey}${search ? `?q=${encodeURIComponent(search)}` : ''}`),
  });
};

export const useUpdateRecord = (objectKey: string) => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) =>
      api<RecordRow>(`/w/${workspaceId}/records/${objectKey}/${id}`, { method: 'PATCH', body: data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId] }),
  });
};

export const RecordRowView = ({
  object,
  record,
  relations,
  onOpen,
}: {
  object: ObjectDefinition;
  record: RecordRow;
  relations: Record<string, RelationTitle>;
  onOpen: () => void;
}) => {
  const { members } = useWorkspace();
  const fieldsByKey = new Map(object.fields.map((field) => [field.key, field]));
  const lead = LEAD_FIELDS[object.key] ? fieldsByKey.get(LEAD_FIELDS[object.key]!) : undefined;
  const meta = (ROW_FIELDS[object.key] ?? []).map((key) => fieldsByKey.get(key)).filter((field): field is FieldDefinition => Boolean(field));
  return (
    <div className="record-row" onClick={onOpen} role="link">
      {object.key === 'target' && <img className="device-thumb" src={deviceArt(record.data.kind)} alt="" />}
      <span className="identifier">{identifierOf(object, record)}</span>
      {lead && <Severity option={optionOf(lead.config.options, record.data[lead.key])} />}
      <span className="title">{titleOf(object, record)}</span>
      <span className="meta">
        {meta.map((field) =>
          field.type === 'user' ? (
            <Avatar key={field.key} member={members.find((member) => member.id === record.data[field.key])} />
          ) : record.data[field.key] !== null && record.data[field.key] !== undefined ? (
            <span key={field.key} className="row muted" style={{ fontSize: 12 }}>
              <FieldDisplay field={field} value={record.data[field.key]} relations={relations} />
            </span>
          ) : null,
        )}
      </span>
      <span className="date">{shortDate(record.updatedAt)}</span>
    </div>
  );
};

export const CreateRecordModal = ({ objectKey, initial = {}, onClose }: { objectKey: string; initial?: Record<string, unknown>; onClose: () => void }) => {
  const { workspaceId, path } = useWorkspace();
  const object = useObject(objectKey);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [data, setData] = useState<Record<string, unknown>>(initial);
  const [error, setError] = useState<string | null>(null);
  if (!object) return null;
  const quickFields = object.fields.filter((field) => field.key !== object.titleField && ['select', 'user', 'relation', 'date'].includes(field.type)).slice(0, 5);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const created = await api<RecordRow>(`/w/${workspaceId}/records/${object.key}`, { body: data });
      await queryClient.invalidateQueries({ queryKey: [workspaceId] });
      onClose();
      navigate(path(`/o/${object.key}/${created.id}`));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : '作れませんでした');
    }
  };
  return (
    <Modal title={`${object.labelSingular}を作る`} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <input
          className="title-input"
          style={{ fontSize: 17, margin: '6px 0' }}
          autoFocus
          placeholder={object.fields.find((field) => field.key === object.titleField)?.label}
          value={String(data[object.titleField] ?? '')}
          onChange={(event) => setData({ ...data, [object.titleField]: event.target.value })}
          onKeyDown={(event) => event.key === 'Escape' && onClose()}
        />
        {quickFields.map((field) => (
          <div className="prop" key={field.key}>
            <span>{field.label}</span>
            <div>
              <FieldEditor field={field} value={data[field.key]} onChange={(value) => setData((current) => ({ ...current, [field.key]: value }))} onDone={() => {}} />
            </div>
          </div>
        ))}
        {error && <div className="error">{error}</div>}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button type="button" className="btn btn-ghost" onClick={onClose}>やめる</button>
          <button className="btn btn-primary">作る</button>
        </div>
      </form>
    </Modal>
  );
};

const groupRecords = (object: ObjectDefinition, records: RecordRow[]) => {
  const groupField = object.fields.find((field) => field.key === object.groupField && field.type === 'select');
  if (!groupField) return { groupField: undefined, groups: [{ key: 'all', label: object.labelPlural, tone: 'gray', records }] };
  const options = groupField.config.options ?? [];
  const groups = options.map((option) => ({ key: option.value, label: option.label, tone: option.tone as string, records: records.filter((record) => record.data[groupField.key] === option.value) }));
  const rest = records.filter((record) => !options.some((option) => option.value === record.data[groupField.key]));
  if (rest.length) groups.push({ key: '', label: '未設定', tone: 'gray', records: rest });
  return { groupField, groups };
};

export const RecordListPage = () => {
  const { objectKey = '' } = useParams();
  const object = useObject(objectKey);
  const { path, canEdit } = useWorkspace();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'list' | 'board'>(() => (localStorage.getItem(`bench-view-${objectKey}`) as 'list' | 'board') ?? 'list');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState<Record<string, unknown> | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const records = useRecords(objectKey, search);
  const update = useUpdateRecord(objectKey);
  if (!object) return <div className="page">見つかりません</div>;
  const Icon = objectIcon(object);
  const { groupField, groups } = groupRecords(object, records.data?.records ?? []);
  const relations = records.data?.relations ?? {};
  const open = (record: RecordRow) => navigate(path(`/o/${object.key}/${record.id}`));
  const switchView = (next: 'list' | 'board') => {
    setView(next);
    localStorage.setItem(`bench-view-${objectKey}`, next);
  };

  return (
    <>
      <div className="topbar">
        <h1>
          <Icon size={15} /> {object.labelPlural}
        </h1>
        <span className="spacer" />
        {groupField && (
          <div className="row" style={{ gap: 2 }}>
            <button className={`btn btn-ghost icon-btn`} title="一覧" onClick={() => switchView('list')} style={view === 'list' ? { color: 'var(--ink)' } : undefined}>
              <List />
            </button>
            <button className={`btn btn-ghost icon-btn`} title="ボード" onClick={() => switchView('board')} style={view === 'board' ? { color: 'var(--ink)' } : undefined}>
              <Columns3 />
            </button>
          </div>
        )}
        {canEdit && (
          <button className="btn btn-primary" onClick={() => setCreating({})}>
            <Plus /> 作る <kbd style={{ background: 'transparent', color: 'inherit', borderColor: 'rgba(255,255,255,.4)' }}>C</kbd>
          </button>
        )}
      </div>
      <div className="list-toolbar">
        <input className="input" placeholder={`${object.labelPlural}を絞り込む`} value={search} onChange={(event) => setSearch(event.target.value)} />
        <span className="faint">{records.data?.records.length ?? 0} 件</span>
      </div>
      <div className="content">
        {records.data && records.data.records.length === 0 ? (
          <Empty image={search ? '/probe/curious.svg' : OBJECT_ART[object.key] ?? '/probe/happy.svg'} title={search ? '見つかりません' : `${object.labelSingular}はまだありません`}>
            {!search && canEdit && (
              <button className="btn btn-primary" onClick={() => setCreating({})}>
                <Plus /> 最初の{object.labelSingular}を作る
              </button>
            )}
          </Empty>
        ) : view === 'board' && groupField ? (
          <div className="board">
            {groups.map((group) => (
              <div
                key={group.key}
                className={`board-column ${dragOver === group.key ? 'drop' : ''}`}
                onDragOver={(event) => {
                  if (!canEdit) return;
                  event.preventDefault();
                  setDragOver(group.key);
                }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(event) => {
                  setDragOver(null);
                  const id = event.dataTransfer.getData('text/plain');
                  if (id) update.mutate({ id, data: { [groupField.key]: group.key || null } });
                }}
              >
                <h3>
                  <span className={`dot tone-${group.tone}`} /> {group.label} <span className="faint">{group.records.length}</span>
                </h3>
                {group.records.map((record) => {
                  const lead = LEAD_FIELDS[object.key] ? object.fields.find((field) => field.key === LEAD_FIELDS[object.key]) : undefined;
                  return (
                    <div key={record.id} className="card" draggable={canEdit} onDragStart={(event) => event.dataTransfer.setData('text/plain', record.id)} onClick={() => open(record)}>
                      <div className="row">
                        {object.key === 'target' && <img className="device-thumb" src={deviceArt(record.data.kind)} alt="" />}
                        <span className="mono faint" style={{ fontSize: 11 }}>{identifierOf(object, record)}</span>
                        {lead && <Severity option={optionOf(lead.config.options, record.data[lead.key])} />}
                      </div>
                      <span className="title">{titleOf(object, record)}</span>
                    </div>
                  );
                })}
                {canEdit && (
                  <button className="btn btn-ghost" onClick={() => setCreating({ [groupField.key]: group.key || null })}>
                    <Plus /> 足す
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          groups
            .filter((group) => group.records.length > 0 || !groupField)
            .map((group) => (
              <section key={group.key}>
                {groupField && (
                  <div
                    className="group-header"
                    onClick={() =>
                      setCollapsed((current) => {
                        const next = new Set(current);
                        if (next.has(group.key)) next.delete(group.key);
                        else next.add(group.key);
                        return next;
                      })
                    }
                  >
                    {collapsed.has(group.key) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    <span className={`dot tone-${group.tone}`} /> {group.label} <span className="count">{group.records.length}</span>
                  </div>
                )}
                {!collapsed.has(group.key) &&
                  group.records.map((record) => <RecordRowView key={record.id} object={object} record={record} relations={relations} onOpen={() => open(record)} />)}
              </section>
            ))
        )}
      </div>
      {creating && <CreateRecordModal objectKey={object.key} initial={creating} onClose={() => setCreating(null)} />}
    </>
  );
};
