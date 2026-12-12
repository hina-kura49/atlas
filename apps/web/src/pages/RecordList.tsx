import { FILTER_OP_LABELS, type FieldDefinition, type ObjectDefinition, type ViewConfig, type ViewFilter } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Columns3, Download, Plus, SlidersHorizontal, Star, Table2, Upload, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiError, type RecordList as RecordListData, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { coerceImport, download, parseCsv, toCsv } from '../csv';
import { FieldDisplay, FieldEditor, isArtField, KindPicker } from '../fields';
import { Avatar, deviceArt, Dialog, Empty, identifierOf, OBJECT_ART, optionOf, Popover, PriorityIcon, shortDate, StatusIcon, titleOf, useToast } from '../ui';
import { PRESETS } from '../presets';
import { useFavorites } from './Shell';

export type SavedView = { id: string; objectKey: string; name: string; type: 'table' | 'board'; config: ViewConfig };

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

export const useViews = () => {
  const { workspaceId } = useWorkspace();
  return useQuery({ queryKey: [workspaceId, 'views'], queryFn: () => api<SavedView[]>(`/w/${workspaceId}/views`) });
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
      setError(caught instanceof ApiError ? caught.message : '作れませんでした');
    }
  };
  return (
    <Dialog
      title={`${object.labelSingular}を作る`}
      onClose={onClose}
      wide={Boolean(artField)}
      footer={
        <>
          <button className="btn" onClick={onClose}>やめる</button>
          <button className="btn btn-primary" onClick={() => void submit()}>作る</button>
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
  if (field.type === 'select' || field.type === 'multiSelect') return values.map((value) => optionOf(field.config.options, value)?.label ?? String(value)).join('・');
  if (field.type === 'user') return values.map((value) => members.find((member) => member.id === value)?.name ?? '?').join('・');
  return values.join('・');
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
          {filter && <span className="value">{['isEmpty', 'isNotEmpty'].includes(filter.op) ? FILTER_OP_LABELS[filter.op].replace('が', '') : `| ${valueLabel(field, filter, members)}`}</span>}
        </button>
      )}
    >
      {() => (
        <>
          <h4>{field.label}で絞る</h4>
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
            <button className="link" onClick={() => onChange({ field: field.key, op: 'isEmpty' })}>空のもの</button>
            <button className="link" onClick={() => onChange({ field: field.key, op: 'isNotEmpty' })}>空でないもの</button>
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
        {ops.map((candidate) => <option key={candidate} value={candidate}>{FILTER_OP_LABELS[candidate]}</option>)}
      </select>
      <input className="input" type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'} value={value} onChange={(event) => setValue(event.target.value)} autoFocus />
      <button className="btn btn-primary">当てる</button>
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
  const { canEdit } = useWorkspace();
  const update = useUpdateRecord(object.key);
  const toast = useToast();
  const columns = config.fields.map((key) => object.fields.find((field) => field.key === key)).filter((field): field is FieldDefinition => Boolean(field));
  const sortOf = (key: string) => config.sorts.find((sort) => sort.field === key);
  const titleField = object.fields.find((field) => field.key === object.titleField);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            {object.key === 'target' && <th style={{ width: 44 }} />}
            <th>ID</th>
            <th className="sortable" onClick={() => onSort(object.titleField)}>{titleField?.label} {sortOf(object.titleField) && (sortOf(object.titleField)!.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</th>
            {columns.map((field) => (
              <th key={field.key} className="sortable" onClick={() => onSort(field.key)}>
                {field.label} {sortOf(field.key) && (sortOf(field.key)!.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
              </th>
            ))}
            <th style={{ textAlign: 'right' }}>更新</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id} className="clickable" onClick={() => onOpen(record)}>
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
                  onSave={(value) => update.mutate({ id: record.id, data: { [field.key]: value } }, { onError: (error) => toast.show(error instanceof ApiError ? error.message : '保存できませんでした') })}
                />
              ))}
              <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="table-foot">{records.length} 件</div>
      {toast.node}
    </div>
  );
};

// ---------- ボード（Linear） ----------

export const LinearBoard = ({ object, records, relations, groupKey, onOpen, onCreate }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle>; groupKey: string; onOpen: (record: RecordRow) => void; onCreate: (initial: Record<string, unknown>) => void }) => {
  const { members, canEdit } = useWorkspace();
  const update = useUpdateRecord(object.key);
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const groupField = object.fields.find((field) => field.key === groupKey);
  if (!groupField) return null;
  const options = groupField.config.options ?? [];
  const columns = [...options.map((option) => ({ key: option.value, label: option.label })), { key: '', label: '未設定' }];
  const leadField = object.fields.find((field) => field.key === LEAD_FIELDS[object.key]);
  const userField = object.fields.find((field) => field.type === 'user');
  const chipFields = object.fields.filter((field) => field.type === 'multiSelect' || (field.type === 'relation' && field.key !== groupKey)).slice(0, 2);
  const art = isArtField(groupField) || object.key === 'target';

  return (
    <div className="lb">
      {columns.map((column) => {
        const items = records.filter((record) => (record.data[groupField.key] ?? '') === column.key);
        if (column.key === '' && items.length === 0) return null;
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
              {canEdit && <button className="add" title="足す" onClick={() => onCreate({ [groupField.key]: column.key || null })}><Plus size={14} /></button>}
            </div>
            {items.map((record) => {
              const member = userField ? members.find((candidate) => candidate.id === record.data[userField.key]) : undefined;
              return (
                <div
                  key={record.id}
                  className={`lb-card ${dragging === record.id ? 'dragging' : ''}`}
                  draggable={canEdit}
                  onDragStart={(event) => { event.dataTransfer.setData('text/plain', record.id); setDragging(record.id); }}
                  onDragEnd={() => setDragging(null)}
                  onClick={() => onOpen(record)}
                >
                  {art && object.key === 'target' && <img className="lb-art" src={deviceArt(record.data.kind)} alt="" />}
                  <div className="lb-id">
                    {identifierOf(object, record)}
                    {member && <Avatar member={member} />}
                  </div>
                  <div className="lb-title">
                    {!isArtField(groupField) && <StatusIcon options={options} value={record.data[groupField.key]} />}
                    <span>{titleOf(object, record)}</span>
                  </div>
                  <div className="lb-meta">
                    {leadField && record.data[leadField.key] != null && (
                      <span className="lb-chip" title={leadField.label}>
                        <PriorityIcon value={record.data[leadField.key]} />
                        {optionOf(leadField.config.options, record.data[leadField.key])?.label}
                      </span>
                    )}
                    {chipFields.flatMap((field) => {
                      const value = record.data[field.key];
                      if (field.type === 'relation' && typeof value === 'string' && relations[value]) {
                        return [<span key={field.key} className="lb-chip">{relations[value]!.identifier}</span>];
                      }
                      if (Array.isArray(value)) {
                        return (value as string[]).slice(0, 3).map((item) => {
                          const option = optionOf(field.config.options, item);
                          return <span key={`${field.key}-${item}`} className="lb-chip"><span className="dot" style={{ background: '#8a8f98' }} />{option?.label ?? item}</span>;
                        });
                      }
                      return [];
                    })}
                  </div>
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

// ---------- 取り込み ----------

const ImportDialog = ({ object, onClose }: { object: ObjectDefinition; onClose: () => void }) => {
  const { workspaceId, members, objects } = useWorkspace();
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<number, string>>({});
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const header = rows[0] ?? [];
  const body = rows.slice(1);

  const load = async (file: File | undefined) => {
    if (!file) return;
    const parsed = parseCsv(await file.text());
    setRows(parsed);
    const auto: Record<number, string> = {};
    (parsed[0] ?? []).forEach((name, index) => {
      const field = object.fields.find((candidate) => candidate.label === name.trim() || candidate.key === name.trim());
      if (field) auto[index] = field.key;
    });
    setMapping(auto);
  };

  const run = async () => {
    setBusy(true);
    // relation は「PRJ-1」の形か題名で探す
    const lookups = new Map<string, Map<string, string>>();
    for (const field of object.fields.filter((candidate) => candidate.type === 'relation' && Object.values(mapping).includes(candidate.key))) {
      const target = field.config.relationObject ?? '';
      const list = await api<RecordListData>(`/w/${workspaceId}/records/${target}`);
      const targetObject = objects.find((candidate) => candidate.key === target);
      const map = new Map<string, string>();
      for (const record of list.records) {
        map.set(identifierOf(targetObject, record), record.id);
        map.set(titleOf(targetObject, record), record.id);
      }
      lookups.set(field.key, map);
    }
    const errors: string[] = [];
    const payload: Record<string, unknown>[] = [];
    body.forEach((row, rowIndex) => {
      const data: Record<string, unknown> = {};
      for (const [column, key] of Object.entries(mapping)) {
        if (!key) continue;
        const field = object.fields.find((candidate) => candidate.key === key)!;
        const { value, error } = coerceImport(field, row[Number(column)] ?? '', members, lookups.get(key) ?? new Map());
        if (error) errors.push(`${rowIndex + 2} 行目: ${error}`);
        else if (value !== null) data[key] = value;
      }
      payload.push(data);
    });
    let created = 0;
    for (let start = 0; start < payload.length; start += 500) {
      const response = await api<{ created: number; results: { row: number; error?: string }[] }>(`/w/${workspaceId}/records/${object.key}/bulk`, { body: { records: payload.slice(start, start + 500) } });
      created += response.created;
      response.results.filter((item) => item.error).forEach((item) => errors.push(`${start + item.row + 2} 行目: ${item.error}`));
    }
    await queryClient.invalidateQueries({ queryKey: [workspaceId] });
    setResult(`${created} 件を取り込みました${errors.length ? `。取り込めなかった値: ${errors.slice(0, 8).join(' / ')}${errors.length > 8 ? ' …' : ''}` : ''}`);
    setBusy(false);
  };

  return (
    <Dialog
      title={`${object.labelPlural}を CSV から取り込む`}
      onClose={onClose}
      wide
      footer={result ? <button className="btn btn-primary" onClick={onClose}>閉じる</button> : (
        <>
          <button className="btn" onClick={onClose}>やめる</button>
          <button className="btn btn-primary" disabled={!body.length || busy || !Object.values(mapping).includes(object.titleField)} onClick={() => void run()}>{body.length} 件を取り込む</button>
        </>
      )}
    >
      {result ? (
        <p>{result}</p>
      ) : (
        <>
          <input type="file" accept=".csv,text/csv" onChange={(event) => void load(event.target.files?.[0])} />
          <p className="help">1 行目は見出し。見出しが項目の名前かキーと同じなら自動でつなぎます。選択肢は表示名でも値でも、メンバーはメールアドレス、つながりは「PRJ-1」の形で書けます。</p>
          {header.length > 0 && (
            <table className="table" style={{ marginTop: 12 }}>
              <thead><tr><th>CSV の列</th><th>例</th><th>入れる項目</th></tr></thead>
              <tbody>
                {header.map((name, index) => (
                  <tr key={index}>
                    <td className="primary">{name}</td>
                    <td className="subdued">{body[0]?.[index]?.slice(0, 30)}</td>
                    <td>
                      <select className="select" value={mapping[index] ?? ''} onChange={(event) => setMapping({ ...mapping, [index]: event.target.value })}>
                        <option value="">（入れない）</option>
                        {object.fields.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Dialog>
  );
};

// ---------- 画面 ----------

export const RecordListPage = () => {
  const { objectKey = '' } = useParams();
  const object = useObject(objectKey);
  const { workspaceId, path, canEdit, members } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const views = useViews();
  const favorites = useFavorites();
  const viewId = searchParams.get('view');
  const savedViews = (views.data ?? []).filter((view) => view.objectKey === objectKey);
  const activeView = savedViews.find((view) => view.id === viewId) ?? null;
  const presetKey = searchParams.get('preset');
  const preset = PRESETS.find((candidate) => candidate.key === presetKey && candidate.objectKey === objectKey);
  const base = useMemo(
    () => (object ? activeView?.config ?? { ...defaultConfig(object), ...(preset ? { filters: preset.filters() } : {}) } : null),
    [object, activeView, preset],
  );
  const [draft, setDraft] = useState<{ key: string; config: ViewConfig; type: 'table' | 'board' } | null>(null);
  const stateKey = `${objectKey}:${viewId ?? 'all'}:${presetKey ?? ''}`;
  const config = draft?.key === stateKey ? draft.config : base;
  const type = draft?.key === stateKey ? draft.type : activeView?.type ?? (localStorage.getItem(`bench-type-${objectKey}`) as 'table' | 'board') ?? 'table';
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState<Record<string, unknown> | null>(null);
  const [importing, setImporting] = useState(false);
  const toast = useToast();
  const records = useRecords(objectKey, { filters: config?.filters, sorts: config?.sorts, q: search });

  if (!object || !config) return <div className="page">見つかりません</div>;
  const dirty = draft?.key === stateKey;
  const change = (next: Partial<ViewConfig>, nextType = type) => {
    setDraft({ key: stateKey, config: { ...config, ...next }, type: nextType });
    if (!activeView) localStorage.setItem(`bench-type-${objectKey}`, nextType);
  };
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
  const favorite = favorites.data?.find((item) => item.viewId && item.viewId === activeView?.id);

  const saveView = async (asNew: boolean) => {
    if (asNew) {
      const name = window.prompt('ビューの名前', activeView ? `${activeView.name}（コピー）` : '新しいビュー');
      if (!name) return;
      const created = await api<SavedView>(`/w/${workspaceId}/views`, { body: { objectKey, name, type, config } });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'views'] });
      setDraft(null);
      setSearchParams({ view: created.id });
    } else if (activeView) {
      await api(`/w/${workspaceId}/views/${activeView.id}`, { method: 'PUT', body: { name: activeView.name, type, config } });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'views'] });
      setDraft(null);
    }
    toast.show('ビューを保存しました');
  };
  const deleteView = async () => {
    if (!activeView || !window.confirm(`ビュー「${activeView.name}」を消しますか？`)) return;
    await api(`/w/${workspaceId}/views/${activeView.id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: [workspaceId] });
    setSearchParams({});
  };
  const toggleFavorite = async () => {
    if (!activeView) return;
    if (favorite) await api(`/w/${workspaceId}/favorites/${favorite.id}`, { method: 'DELETE' });
    else await api(`/w/${workspaceId}/favorites`, { body: { viewId: activeView.id } });
    await queryClient.invalidateQueries({ queryKey: [workspaceId, 'favorites'] });
  };
  const open = (record: RecordRow) => navigate(path(`/o/${object.key}/${record.id}`));

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">{object.labelPlural}</h1>
        <div className="actions">
          <button className="btn" onClick={() => download(`${object.key}.csv`, toCsv(object, list, relations, members))}><Download /> 書き出す</button>
          {canEdit && <button className="btn" onClick={() => setImporting(true)}><Upload /> 取り込む</button>}
          {canEdit && <button className="btn btn-primary" onClick={() => setCreating({})}><Plus /> {object.labelSingular}を作る</button>}
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${!activeView && !preset ? 'active' : ''}`} onClick={() => { setDraft(null); setSearchParams({}); }}>すべて</button>
        {preset && <button className="tab active">{preset.label}</button>}
        {savedViews.map((view) => (
          <button key={view.id} className={`tab ${activeView?.id === view.id ? 'active' : ''}`} onClick={() => { setDraft(null); setSearchParams({ view: view.id }); }}>
            {view.name}
          </button>
        ))}
      </div>

      <div className="toolbar">
        {pillFields.map((field) => (
          <FilterPill key={field.key} field={field} filter={config.filters.find((filter) => filter.field === field.key)} onChange={(filter) => setFilter(field.key, filter)} onRemove={() => setFilter(field.key, null)} />
        ))}
        {extraFilterFields.map((field) => (
          <FilterPill key={field.key} field={field} filter={config.filters.find((filter) => filter.field === field.key)} onChange={(filter) => setFilter(field.key, filter)} onRemove={() => setFilter(field.key, null)} />
        ))}
        <Popover trigger={(toggle) => <button className="filter-pill" onClick={toggle}><Plus /> ほかの項目</button>}>
          {(close) => (
            <>
              <h4>絞り込む項目</h4>
              {object.fields.filter((field) => !pillFields.includes(field)).map((field) => (
                <div key={field.key} className="check-row" onClick={() => { setFilter(field.key, { field: field.key, op: 'isNotEmpty' }); close(); }}>{field.label}</div>
              ))}
            </>
          )}
        </Popover>
        <input className="input search-input" placeholder="題名で探す" value={search} onChange={(event) => setSearch(event.target.value)} />
        <span className="grow" />
        <div className="row" style={{ gap: 0 }}>
          <button className={`btn ${type === 'table' ? '' : 'btn-ghost'}`} onClick={() => change({}, 'table')}><Table2 /> 表</button>
          {groupKey && <button className={`btn ${type === 'board' ? '' : 'btn-ghost'}`} onClick={() => change({}, 'board')}><Columns3 /> ボード</button>}
        </div>
        <Popover
          align="right"
          trigger={(toggle) => <button className="btn" onClick={toggle}><SlidersHorizontal /> 表示</button>}
        >
          {() => (
            <>
              {type === 'board' ? (
                <>
                  <h4>列にする項目</h4>
                  {groupable.map((field) => (
                    <label key={field.key} className="check-row">
                      <input type="radio" checked={groupKey === field.key} onChange={() => change({ groupField: field.key })} /> {field.label}
                    </label>
                  ))}
                </>
              ) : (
                <>
                  <h4>表に出す項目</h4>
                  {object.fields.filter((field) => field.key !== object.titleField).map((field) => (
                    <label key={field.key} className="check-row">
                      <input
                        type="checkbox"
                        checked={config.fields.includes(field.key)}
                        onChange={() => change({ fields: config.fields.includes(field.key) ? config.fields.filter((key) => key !== field.key) : [...config.fields, field.key] })}
                      />
                      {field.label}
                    </label>
                  ))}
                </>
              )}
            </>
          )}
        </Popover>
        {dirty && activeView && <button className="btn btn-primary" onClick={() => void saveView(false)}>ビューを更新</button>}
        {(dirty || !activeView) && <button className="btn" onClick={() => void saveView(true)}>ビューとして保存</button>}
        {activeView && <button className="btn btn-ghost icon-btn" title="お気に入り" onClick={() => void toggleFavorite()}><Star fill={favorite ? '#f5b400' : 'none'} color={favorite ? '#f5b400' : undefined} /></button>}
        {activeView && <button className="btn btn-ghost btn-danger" onClick={() => void deleteView()}>ビューを消す</button>}
      </div>

      {records.data && list.length === 0 ? (
        <Empty image={search || config.filters.length ? '/reflex/security/scan.svg' : OBJECT_ART[object.key] ?? '/reflex/boards/pcb.svg'} title={search || config.filters.length ? '当てはまるものがありません' : `${object.labelSingular}はまだありません`}>
          {!search && !config.filters.length && canEdit && <button className="btn btn-primary" onClick={() => setCreating({})}><Plus /> 最初の{object.labelSingular}を作る</button>}
        </Empty>
      ) : type === 'board' && groupKey ? (
        <LinearBoard object={object} records={list} relations={relations} groupKey={groupKey} onOpen={open} onCreate={setCreating} />
      ) : (
        <RecordTable object={object} records={list} relations={relations} config={config} onSort={toggleSort} onOpen={open} />
      )}

      {creating && <CreateRecordDialog objectKey={object.key} initial={creating} onClose={() => setCreating(null)} />}
      {importing && <ImportDialog object={object} onClose={() => setImporting(false)} />}
      {toast.node}
    </div>
  );
};

