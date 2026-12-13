import { FILTER_OP_LABELS, type FieldDefinition, type ObjectDefinition, type ViewConfig, type ViewFilter } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Columns3, Plus, SlidersHorizontal, Table2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError, type RecordList as RecordListData, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { t } from '../i18n';
import { ProgressCell, useProjectProgress } from '../projects';
import { FieldDisplay, FieldEditor, isArtField, KindPicker } from '../fields';
import { Avatar, deviceArt, Dialog, Empty, identifierOf, OBJECT_ART, optionOf, Popover, PriorityIcon, shortDate, StatusIcon, titleOf, useToast } from '../ui';

// 表は画面の幅に収める。題名の列が残りの幅を使い、ほかの列は種類ごとの幅にする
const COLUMN_WIDTH: Partial<Record<FieldDefinition['type'], number>> = { select: 104, multiSelect: 140, user: 120, relation: 160, date: 100, number: 80, boolean: 72, url: 150, text: 140 };

// 表示の設定（Linear の「表示」のように）。種類ごとにこのブラウザに残す
export type Display = { cardFields: string[]; showEmpty: boolean };
const defaultDisplay = (object: ObjectDefinition): Display => {
  const lead = object.fields.find((field) => field.key === LEAD_FIELDS[object.key]);
  const user = object.fields.find((field) => field.type === 'user');
  const chips = object.fields.filter((field) => field.type === 'multiSelect' || (field.type === 'relation' && field.key !== object.groupField)).slice(0, 2);
  return { cardFields: ['id', ...[lead, user, ...chips].filter(Boolean).map((field) => field!.key)], showEmpty: true };
};
type Stored = { type: 'table' | 'board'; config: ViewConfig; display: Display };
const storageKey = (workspaceId: string, objectKey: string) => `bench-view:${workspaceId}:${objectKey}`;
const loadStored = (workspaceId: string, objectKey: string): Partial<Stored> => {
  try {
    return JSON.parse(localStorage.getItem(storageKey(workspaceId, objectKey)) ?? '{}') as Partial<Stored>;
  } catch {
    return {};
  }
};

const LEAD_FIELDS: Record<string, string> = { finding: 'severity', task: 'priority' };

const defaultConfig = (object: ObjectDefinition): ViewConfig => ({
  filters: [],
  sorts: [],
  fields: object.fields.filter((field) => field.key !== object.titleField && field.type !== 'longText').slice(0, 6).map((field) => field.key),
  groupField: object.groupField,
});

export const useRecords = (objectKey: string, options: { filters?: ViewFilter[]; sorts?: ViewConfig['sorts']; q?: string } = {}) => {
  const { workspaceId } = useWorkspace();
  const params = new URLSearchParams();
  if (options.filters?.length) params.set('filter', JSON.stringify(options.filters));
  if (options.sorts?.length) params.set('sort', JSON.stringify(options.sorts));
  if (options.q) params.set('q', options.q);
  const query = params.toString();
  return useQuery({
    queryKey: [workspaceId, 'records', objectKey, query],
    queryFn: () => api<RecordListData>(`/w/${workspaceId}/records/${objectKey}${query ? `?${query}` : ''}`),
  });
};

export const useUpdateRecord = (objectKey: string) => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Record<string, unknown> }) => api<RecordRow>(`/w/${workspaceId}/records/${objectKey}/${id}`, { method: 'PATCH', body: data }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId] }),
  });
};

// ---------- 作る ----------

export const CreateRecordDialog = ({ objectKey, initial = {}, onClose }: { objectKey: string; initial?: Record<string, unknown>; onClose: () => void }) => {
  const { workspaceId, path } = useWorkspace();
  const object = useObject(objectKey);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [data, setData] = useState<Record<string, unknown>>(initial);
  const [error, setError] = useState<string | null>(null);
  if (!object) return null;
  const artField = object.fields.find(isArtField);
  const quickFields = object.fields.filter(
    (field, index, all) =>
      field !== artField &&
      field.key !== object.titleField &&
      (initial[field.key] !== undefined ||
        (['select', 'user', 'relation', 'date'].includes(field.type) && all.filter((candidate) => candidate !== artField && candidate.key !== object.titleField && ['select', 'user', 'relation', 'date'].includes(candidate.type)).indexOf(field) < 5)),
  );
  const set = (key: string, value: unknown) => setData((current) => ({ ...current, [key]: value }));
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    try {
      const created = await api<RecordRow>(`/w/${workspaceId}/records/${object.key}`, { body: data });
      await queryClient.invalidateQueries({ queryKey: [workspaceId] });
      onClose();
      navigate(path(`/o/${object.key}/${created.id}`));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('作れませんでした'));
    }
  };
  return (
    <Dialog
      title={t('{object}を作る', { object: object.labelSingular })}
      onClose={onClose}
      wide={Boolean(artField)}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('やめる')}</button>
          <button className="btn btn-primary" onClick={() => void submit()}>{t('作る')}</button>
        </>
      }
    >
      <form onSubmit={submit}>
        <label className="label">{object.fields.find((field) => field.key === object.titleField)?.label}</label>
        <input className="input" autoFocus value={String(data[object.titleField] ?? '')} onChange={(event) => set(object.titleField, event.target.value)} />
        {artField && (
          <>
            <label className="label">{artField.label}</label>
            <KindPicker field={artField} value={data[artField.key]} onChange={(value) => set(artField.key, value)} />
          </>
        )}
        {quickFields.map((field) => (
          <div key={field.key}>
            <label className="label">{field.label}</label>
            <FieldEditor field={field} value={data[field.key]} onChange={(value) => set(field.key, value)} onDone={() => {}} autoFocus={false} />
          </div>
        ))}
        {error && <div className="error">{error}</div>}
        <button hidden />
      </form>
    </Dialog>
  );
};

// ---------- 絞り込みの部品（Stripe のフィルターの丸い札） ----------

const valueLabel = (field: FieldDefinition, filter: ViewFilter, members: { id: string; name: string }[]): string => {
  const values = Array.isArray(filter.value) ? filter.value : [filter.value];
  if (field.type === 'select' || field.type === 'multiSelect') return values.map((value) => optionOf(field.config.options, value)?.label ?? String(value)).join(t('・'));
  if (field.type === 'user') return values.map((value) => members.find((member) => member.id === value)?.name ?? '?').join(t('・'));
  return values.join(t('・'));
};

const FilterPill = ({ field, filter, onChange, onRemove }: { field: FieldDefinition; filter: ViewFilter | undefined; onChange: (filter: ViewFilter) => void; onRemove: () => void }) => {
  const { members } = useWorkspace();
  const choices = field.type === 'user' ? members.map((member) => ({ value: member.id, label: member.name })) : field.config.options;
  const selected = new Set(Array.isArray(filter?.value) ? (filter!.value as string[]) : filter?.value !== undefined ? [String(filter.value)] : []);
  return (
    <Popover
      trigger={(toggle) => (
        <button className={`filter-pill ${filter ? 'on' : ''}`} onClick={toggle}>
          {filter ? <X onClick={(event) => { event.stopPropagation(); onRemove(); }} /> : <Plus />}
          {field.label}
          {filter && <span className="value">{['isEmpty', 'isNotEmpty'].includes(filter.op) ? (filter.op === 'isEmpty' ? t('空') : t('空でない')) : `| ${valueLabel(field, filter, members)}`}</span>}
        </button>
      )}
    >
      {() => (
        <>
          <h4>{t('{field}で絞る', { field: field.label })}</h4>
          {choices ? (
            choices.map((choice) => (
              <label key={choice.value} className="check-row">
                <input
                  type="checkbox"
                  checked={selected.has(choice.value)}
                  onChange={() => {
                    const next = new Set(selected);
                    if (next.has(choice.value)) next.delete(choice.value);
                    else next.add(choice.value);
                    if (next.size === 0) onRemove();
                    else onChange({ field: field.key, op: 'in', value: [...next] });
                  }}
                />
                {choice.label}
              </label>
            ))
          ) : (
            <TextFilter field={field} filter={filter} onChange={onChange} />
          )}
          <div className="row" style={{ marginTop: 8 }}>
            <button className="link" onClick={() => onChange({ field: field.key, op: 'isEmpty' })}>{t('空のもの')}</button>
            <button className="link" onClick={() => onChange({ field: field.key, op: 'isNotEmpty' })}>{t('空でないもの')}</button>
          </div>
        </>
      )}
    </Popover>
  );
};

const TextFilter = ({ field, filter, onChange }: { field: FieldDefinition; filter: ViewFilter | undefined; onChange: (filter: ViewFilter) => void }) => {
  const ops = field.type === 'number' || field.type === 'date' ? (['eq', 'gte', 'lte'] as const) : (['contains', 'eq'] as const);
  const [op, setOp] = useState<ViewFilter['op']>(filter?.op && (ops as readonly string[]).includes(filter.op) ? filter.op : ops[0]);
  const [value, setValue] = useState(String(filter?.value ?? ''));
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); onChange({ field: field.key, op, value: field.type === 'number' ? Number(value) : value }); }}>
      <select className="select" value={op} onChange={(event) => setOp(event.target.value as ViewFilter['op'])}>
        {ops.map((candidate) => <option key={candidate} value={candidate}>{t(FILTER_OP_LABELS[candidate])}</option>)}
      </select>
      <input className="input" type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'} value={value} onChange={(event) => setValue(event.target.value)} autoFocus />
      <button className="btn btn-primary">{t('当てる')}</button>
    </form>
  );
};

// ---------- 表（Stripe） ----------

const EditableCell = ({ field, record, relations, editable, onSave }: { field: FieldDefinition; record: RecordRow; relations: Record<string, RelationTitle>; editable: boolean; onSave: (value: unknown) => void }) => {
  const [editing, setEditing] = useState(false);
  if (editing && !isArtField(field)) {
    return (
      <td onClick={(event) => event.stopPropagation()} style={{ minWidth: 180 }}>
        <FieldEditor field={field} value={record.data[field.key]} onChange={onSave} onDone={() => setEditing(false)} />
      </td>
    );
  }
  return (
    <td onClick={(event) => { if (editable && field.type !== 'longText' && !isArtField(field)) { event.stopPropagation(); setEditing(true); } }}>
      <div className="cell-edit">
        <FieldDisplay field={field} value={record.data[field.key]} relations={relations} />
      </div>
    </td>
  );
};

const RecordTable = ({ object, records, relations, config, onSort, onOpen }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle>; config: ViewConfig; onSort: (field: string) => void; onOpen: (record: RecordRow) => void }) => {
  const progressOf = useProjectProgress();
  const isProject = object.key === 'project';
  const { canEdit } = useWorkspace();
  const update = useUpdateRecord(object.key);
  const toast = useToast();
  const columns = config.fields.map((key) => object.fields.find((field) => field.key === key)).filter((field): field is FieldDefinition => Boolean(field));
  const sortOf = (key: string) => config.sorts.find((sort) => sort.field === key);
  const titleField = object.fields.find((field) => field.key === object.titleField);
  return (
    <div className="table-wrap">
      <table className="table table-fit">
        <thead>
          <tr>
            {object.key === 'target' && <th style={{ width: 44 }} />}
            <th style={{ width: 68 }}>ID</th>
            <th className="sortable" onClick={() => onSort(object.titleField)}>{titleField?.label} {sortOf(object.titleField) && (sortOf(object.titleField)!.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</th>
            {columns.map((field) => (
              <th key={field.key} className="sortable" style={{ width: COLUMN_WIDTH[field.type] ?? 140 }} onClick={() => onSort(field.key)}>
                {field.label} {sortOf(field.key) && (sortOf(field.key)!.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
              </th>
            ))}
            {isProject && <th style={{ width: 150 }}>{t('進み具合')}</th>}
            <th style={{ width: 76, textAlign: 'right' }}>{t('更新')}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id} data-record-id={record.id} className="clickable" onClick={() => onOpen(record)}>
              {object.key === 'target' && <td><img className="thumb" src={deviceArt(record.data.kind)} alt="" /></td>}
              <td className="id">{identifierOf(object, record)}</td>
              <td className="primary">{titleOf(object, record)}</td>
              {columns.map((field) => (
                <EditableCell
                  key={field.key}
                  field={field}
                  record={record}
                  relations={relations}
                  editable={canEdit}
                  onSave={(value) => update.mutate({ id: record.id, data: { [field.key]: value } }, { onError: (error) => toast.show(error instanceof ApiError ? error.message : t('保存できませんでした')) })}
                />
              ))}
              {isProject && <td><ProgressCell progress={progressOf(record.id)} /></td>}
              <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="table-foot">{t('{count} 件', { count: records.length })}</div>
      {toast.node}
    </div>
  );
};

// ---------- ボード（Linear） ----------

// カードの小さな札。選択肢は優先度・深刻度ならしるし、ほかは点。つながりは番号
const cardChips = (field: FieldDefinition, value: unknown, relations: Record<string, RelationTitle>) => {
  if (value == null || value === '') return [];
  switch (field.type) {
    case 'select': {
      const option = optionOf(field.config.options, value);
      return [
        <span key={field.key} className="lb-chip" title={field.label}>
          {['critical', 'urgent', 'high', 'medium', 'low', 'info'].includes(String(value)) ? <PriorityIcon value={value} /> : <span className="dot" style={{ background: '#8a8f98' }} />}
          {option?.label ?? String(value)}
        </span>,
      ];
    }
    case 'multiSelect':
      return (value as string[]).slice(0, 3).map((item) => (
        <span key={`${field.key}-${item}`} className="lb-chip"><span className="dot" style={{ background: '#8a8f98' }} />{optionOf(field.config.options, item)?.label ?? item}</span>
      ));
    case 'relation':
      return typeof value === 'string' && relations[value] ? [<span key={field.key} className="lb-chip" title={relations[value]!.title}>{relations[value]!.identifier}</span>] : [];
    case 'date':
      return [<span key={field.key} className="lb-chip" title={field.label}>{shortDate(String(value))}</span>];
    case 'boolean':
      return value ? [<span key={field.key} className="lb-chip">{field.label}</span>] : [];
    case 'longText':
      return [];
    default:
      return [<span key={field.key} className="lb-chip" title={field.label}>{String(value).slice(0, 24)}</span>];
  }
};

export const LinearBoard = ({ object, records, relations, groupKey, display, onOpen, onCreate }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle>; groupKey: string; display: Display; onOpen: (record: RecordRow) => void; onCreate: (initial: Record<string, unknown>) => void }) => {
  const { members, canEdit } = useWorkspace();
  const update = useUpdateRecord(object.key);
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const groupField = object.fields.find((field) => field.key === groupKey);
  if (!groupField) return null;
  const options = groupField.config.options ?? [];
  const columns = [...options.map((option) => ({ key: option.value, label: option.label })), { key: '', label: t('未設定') }];
  const shown = (key: string) => display.cardFields.includes(key);
  const userField = object.fields.find((field) => field.type === 'user' && shown(field.key));
  const metaFields = display.cardFields
    .map((key) => object.fields.find((field) => field.key === key))
    .filter((field): field is FieldDefinition => Boolean(field) && field!.key !== groupKey && field!.key !== userField?.key && field!.key !== object.titleField);
  const art = isArtField(groupField) || object.key === 'target';

  return (
    <div className="lb">
      {columns.map((column) => {
        const items = records.filter((record) => (record.data[groupField.key] ?? '') === column.key);
        if (items.length === 0 && (column.key === '' || !display.showEmpty)) return null;
        return (
          <div
            key={column.key}
            className={`lb-col ${over === column.key ? 'drop' : ''}`}
            onDragOver={(event) => { if (canEdit) { event.preventDefault(); setOver(column.key); } }}
            onDragLeave={() => setOver(null)}
            onDrop={(event) => {
              setOver(null);
              const id = event.dataTransfer.getData('text/plain');
              if (id) update.mutate({ id, data: { [groupField.key]: column.key || null } });
            }}
          >
            <div className="lb-head">
              {isArtField(groupField) ? <img src={deviceArt(column.key)} alt="" width={20} height={18} style={{ objectFit: 'contain' }} /> : <StatusIcon options={options} value={column.key} />}
              {column.label} <span className="count">{items.length}</span>
              {canEdit && <button className="add" title={t('足す')} onClick={() => onCreate({ [groupField.key]: column.key || null })}><Plus size={14} /></button>}
            </div>
            {items.map((record) => {
              const member = userField ? members.find((candidate) => candidate.id === record.data[userField.key]) : undefined;
              return (
                <div
                  key={record.id}
                  data-record-id={record.id}
                  className={`lb-card ${dragging === record.id ? 'dragging' : ''}`}
                  draggable={canEdit}
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', record.id); setDragging(record.id); }}
                  onDragEnd={() => setDragging(null)}
                  onClick={() => onOpen(record)}
                >
                  {art && object.key === 'target' && <img className="lb-art" src={deviceArt(record.data.kind)} alt="" />}
                  {shown('id') && (
                    <div className="lb-id">
                      {identifierOf(object, record)}
                      {member && <Avatar member={member} />}
                    </div>
                  )}
                  <div className="lb-title">
                    {!isArtField(groupField) && <StatusIcon options={options} value={record.data[groupField.key]} />}
                    <span className="grow">{titleOf(object, record)}</span>
                    {!shown('id') && member && <Avatar member={member} />}
                  </div>
                  {metaFields.some((field) => record.data[field.key] != null && record.data[field.key] !== '') && (
                    <div className="lb-meta">
                      {metaFields.flatMap((field) => cardChips(field, record.data[field.key], relations))}
                    </div>
                  )}
                </div>
              );
            })}
            {items.length === 0 && <div className="lb-empty" />}
          </div>
        );
      })}
    </div>
  );
};

// ---------- 画面 ----------

export const RecordListPage = () => {
  const { objectKey = '' } = useParams();
  const object = useObject(objectKey);
  const { path, canEdit, workspaceId } = useWorkspace();
  const navigate = useNavigate();
  // 絞り込み・並び・表示は、種類ごとにこのブラウザに残す
  const [version, setVersion] = useState(0);
  const stored = useMemo(() => loadStored(workspaceId, objectKey), [workspaceId, objectKey, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<{ key: string } & Stored | null>(null);
  const current: Stored | null = !object ? null : draft?.key === objectKey ? draft : {
    type: stored.type ?? (localStorage.getItem(`bench-type-${objectKey}`) as 'table' | 'board' | null) ?? 'table',
    config: { ...defaultConfig(object), ...stored.config },
    display: { ...defaultDisplay(object), ...stored.display },
  };
  const config = current?.config ?? null;
  const type = current?.type ?? 'table';
  const display = current?.display ?? { cardFields: [], showEmpty: true };
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState<Record<string, unknown> | null>(null);
  // はじめの一歩から来たとき（?new=1）は、すぐ作るダイアログを開く
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    if (canEdit) setCreating({});
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams, canEdit]);
  const records = useRecords(objectKey, { filters: config?.filters, sorts: config?.sorts, q: search });

  if (!object || !config) return <div className="page">{t('見つかりません')}</div>;
  const save = (next: Stored) => {
    setDraft({ key: objectKey, ...next });
    localStorage.setItem(storageKey(workspaceId, objectKey), JSON.stringify(next));
  };
  const change = (next: Partial<ViewConfig>, nextType = type) => save({ type: nextType, config: { ...config, ...next }, display });
  const changeDisplay = (next: Partial<Display>) => save({ type, config, display: { ...display, ...next } });
  const reset = () => {
    localStorage.removeItem(storageKey(workspaceId, objectKey));
    setDraft(null);
    setVersion((version) => version + 1);
  };
  const shownKeys = type === 'board' ? display.cardFields : config.fields;
  const toggleShown = (key: string) => {
    const next = shownKeys.includes(key) ? shownKeys.filter((item) => item !== key) : [...shownKeys, key];
    if (type === 'board') changeDisplay({ cardFields: next });
    else change({ fields: next });
  };
  const sortable = object.fields.filter((field) => !['longText', 'multiSelect'].includes(field.type));
  const order = config.sorts[0];
  const setFilter = (key: string, filter: ViewFilter | null) => change({ filters: [...config.filters.filter((item) => item.field !== key), ...(filter ? [filter] : [])] });
  const toggleSort = (key: string) => {
    const current = config.sorts.find((sort) => sort.field === key);
    change({ sorts: current ? (current.direction === 'asc' ? [{ field: key, direction: 'desc' }] : []) : [{ field: key, direction: 'asc' }] });
  };
  const groupable = object.fields.filter((field) => field.type === 'select');
  const groupKey = config.groupField ?? groupable[0]?.key ?? null;
  const pillFields = object.fields.filter((field) => ['select', 'multiSelect', 'user'].includes(field.type)).slice(0, 4);
  const extraFilterFields = object.fields.filter((field) => !pillFields.includes(field) && config.filters.some((filter) => filter.field === field.key));
  const relations = records.data?.relations ?? {};
  const list = records.data?.records ?? [];
  const open = (record: RecordRow) => navigate(path(`/o/${object.key}/${record.id}`));

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{object.labelPlural}</h1>
        <div className="actions">
          {canEdit && <button className="btn btn-primary" onClick={() => setCreating({})}><Plus /> {t('{object}を作る', { object: object.labelSingular })}</button>}
        </div>
      </div>

      <div className="toolbar">
        {pillFields.map((field) => (
          <FilterPill key={field.key} field={field} filter={config.filters.find((filter) => filter.field === field.key)} onChange={(filter) => setFilter(field.key, filter)} onRemove={() => setFilter(field.key, null)} />
        ))}
        {extraFilterFields.map((field) => (
          <FilterPill key={field.key} field={field} filter={config.filters.find((filter) => filter.field === field.key)} onChange={(filter) => setFilter(field.key, filter)} onRemove={() => setFilter(field.key, null)} />
        ))}
        <Popover trigger={(toggle) => <button className="filter-pill" onClick={toggle}><Plus /> {t('ほかの項目')}</button>}>
          {(close) => (
            <>
              <h4>{t('絞り込む項目')}</h4>
              {object.fields.filter((field) => !pillFields.includes(field)).map((field) => (
                <div key={field.key} className="check-row" onClick={() => { setFilter(field.key, { field: field.key, op: 'isNotEmpty' }); close(); }}>{field.label}</div>
              ))}
            </>
          )}
        </Popover>
        <input className="input search-input" placeholder={t('題名で探す')} value={search} onChange={(event) => setSearch(event.target.value)} />
        <span className="grow" />
        <div className="segmented view-switch" role="group" aria-label={t('表示の形')}>
          <button className={type === 'table' ? 'active' : ''} aria-pressed={type === 'table'} onClick={() => change({}, 'table')}><Table2 /> {t('表')}</button>
          {groupKey && <button className={type === 'board' ? 'active' : ''} aria-pressed={type === 'board'} onClick={() => change({}, 'board')}><Columns3 /> {t('ボード')}</button>}
        </div>
        <Popover
          align="right"
          trigger={(toggle) => <button className="btn" onClick={toggle}><SlidersHorizontal /> {t('表示')}</button>}
        >
          {() => (
            <div className="display-menu">
              <div className="display-tabs">
                <button className={type === 'table' ? 'active' : ''} onClick={() => change({}, 'table')}><Table2 size={16} /> {t('表')}</button>
                <button className={type === 'board' ? 'active' : ''} disabled={!groupKey} onClick={() => change({}, 'board')}><Columns3 size={16} /> {t('ボード')}</button>
              </div>
              {type === 'board' && (
                <div className="display-row">
                  <span>{t('まとめ方')}</span>
                  <select className="select" value={groupKey ?? ''} onChange={(event) => change({ groupField: event.target.value })}>
                    {groupable.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                </div>
              )}
              <div className="display-row">
                <span>{t('並び順')}</span>
                <div className="row" style={{ gap: 4 }}>
                  <select className="select" value={order?.field ?? ''} onChange={(event) => change({ sorts: event.target.value ? [{ field: event.target.value, direction: order?.direction ?? 'asc' }] : [] })}>
                    <option value="">{t('更新した順')}</option>
                    {sortable.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                  <button className="btn icon-btn" title={order?.direction === 'desc' ? t('大きい順') : t('小さい順')} disabled={!order} onClick={() => order && change({ sorts: [{ field: order.field, direction: order.direction === 'asc' ? 'desc' : 'asc' }] })}>
                    {order?.direction === 'desc' ? <ArrowDown /> : <ArrowUp />}
                  </button>
                </div>
              </div>
              {type === 'board' && (
                <label className="display-row toggle">
                  <span>{t('空の列を出す')}</span>
                  <input type="checkbox" checked={display.showEmpty} onChange={(event) => changeDisplay({ showEmpty: event.target.checked })} />
                </label>
              )}
              <div className="display-section">{type === 'board' ? t('カードに出す項目') : t('表に出す項目')}</div>
              <div className="display-chips">
                {type === 'board' && (
                  <button className={shownKeys.includes('id') ? 'on' : ''} onClick={() => toggleShown('id')}>ID</button>
                )}
                {object.fields.filter((field) => field.key !== object.titleField && !(type === 'board' && (field.key === groupKey || field.type === 'longText'))).map((field) => (
                  <button key={field.key} className={shownKeys.includes(field.key) ? 'on' : ''} onClick={() => toggleShown(field.key)}>{field.label}</button>
                ))}
              </div>
              <div className="display-foot">
                <button className="link" onClick={reset}>{t('最初の形に戻す')}</button>
              </div>
            </div>
          )}
        </Popover>
      </div>

      {records.data && list.length === 0 ? (
        <Empty image={search || config.filters.length ? '/reflex/security/scan.svg' : OBJECT_ART[object.key] ?? '/reflex/boards/pcb.svg'} title={search || config.filters.length ? t('当てはまるものがありません') : t('{object}はまだありません', { object: object.labelSingular })}>
          {!search && !config.filters.length && canEdit && <button className="btn btn-primary" onClick={() => setCreating({})}><Plus /> {t('最初の{object}を作る', { object: object.labelSingular })}</button>}
        </Empty>
      ) : type === 'board' && groupKey ? (
        <LinearBoard object={object} records={list} relations={relations} groupKey={groupKey} display={display} onOpen={open} onCreate={setCreating} />
      ) : (
        <RecordTable object={object} records={list} relations={relations} config={config} onSort={toggleSort} onOpen={open} />
      )}

      {creating && <CreateRecordDialog objectKey={object.key} initial={creating} onClose={() => setCreating(null)} />}
    </div>
  );
};

