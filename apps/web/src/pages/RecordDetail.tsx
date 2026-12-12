import { AI_PRESETS, daysBetween, DEADLINE_SOON_DAYS, OPEN_REPORT_STATUSES, type AutomationTrigger, type FieldDefinition, type ObjectDefinition } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Download, FileDown, FileText, MessageSquare, Paperclip, Pencil, Play, Plus, Sparkles, Star, Trash2, Workflow, Zap } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { FieldDisplay, isArtField, PropertyRow } from '../fields';
import { Badge, deviceArt, Dialog, Empty, fullDate, identifierOf, Md, optionOf, Popover, shortDate, titleOf, useToast } from '../ui';
import { CreateRecordDialog, useUpdateRecord } from './RecordList';
import { useFavorites } from './Shell';

type Detail = { record: RecordRow; backlinks: RecordRow[]; relations: Record<string, RelationTitle> };
type TimelineEvent = { id: string; type: string; actorKind: string; actorUserId: string | null; payload: Record<string, unknown> & { changed?: string[]; restored?: boolean }; createdAt: string };
type Comment = { id: string; authorKind: 'user' | 'ai' | 'automation'; authorUserId: string | null; body: string; createdAt: string };
type FileRow = { id: string; name: string; size: number; sha256: string; createdAt: string };
type Job = { id: string; provider: string; status: string; error: string | null; createdAt: string };
type Timeline = { events: TimelineEvent[]; comments: Comment[]; files: FileRow[]; jobs: Job[] };
type Note = { id: string; title: string; body: string; createdBy: string | null; updatedAt: string };
type Automation = { id: string; name: string; enabled: boolean; trigger: AutomationTrigger };
type Tab = 'overview' | 'activity' | 'tasks' | 'notes' | 'files';

const formatSize = (size: number) => (size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`);

const LongField = ({ field, value, editable, onSave }: { field: FieldDefinition; value: unknown; editable: boolean; onSave: (value: string | null) => void }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const text = String(value ?? '');
  const start = () => { setDraft(text); setEditing(true); };
  return (
    <div className="long-field">
      <h3>
        {field.label}
        {editable && !editing && <button className="btn btn-ghost icon-btn" style={{ height: 22, width: 22 }} onClick={start} title="編集"><Pencil size={12} /></button>}
      </h3>
      {editing ? (
        <div className="stack">
          <textarea className="textarea mono" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} />
          <div className="row">
            <button className="btn btn-primary" onClick={() => { onSave(draft.trim() ? draft : null); setEditing(false); }}>保存</button>
            <button className="btn" onClick={() => setEditing(false)}>やめる</button>
            <span className="help">Markdown が使えます</span>
          </div>
        </div>
      ) : (
        <div className={`markdown ${editable ? 'editable' : ''}`} onClick={() => editable && !text && start()} onDoubleClick={() => editable && start()}>
          {text ? <Md>{text}</Md> : <span className="placeholder">{editable ? 'クリックして書く…' : '—'}</span>}
        </div>
      )}
    </div>
  );
};

const describeEvent = (event: TimelineEvent, object: ObjectDefinition): string => {
  switch (event.type) {
    case 'record.created':
      return `${object.labelSingular}を作成`;
    case 'record.updated':
      return event.payload.restored ? 'ごみ箱から戻した' : `${(event.payload.changed ?? []).map((key) => object.fields.find((field) => field.key === key)?.label ?? key).join('・')}を変更`;
    case 'file.uploaded':
      return `「${String(event.payload.name ?? '')}」を添付`;
    case 'ai.completed':
      return `AI の依頼が${event.payload.status === 'succeeded' ? '完了' : '失敗'}`;
    default:
      return event.type;
  }
};

const AiCard = ({ record, object }: { record: RecordRow; object: ObjectDefinition }) => {
  const { workspaceId, canEdit, path } = useWorkspace();
  const queryClient = useQueryClient();
  const [custom, setCustom] = useState('');
  const [provider, setProvider] = useState('any');
  const [message, setMessage] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: (prompt: string) => api(`/w/${workspaceId}/ai-jobs`, { body: { recordId: record.id, provider, prompt, writeBack: { type: 'comment' } } }),
    onSuccess: () => {
      setMessage('依頼しました。あなたのランナーが処理すると「動き」に届きます。');
      setCustom('');
      void queryClient.invalidateQueries({ queryKey: [workspaceId, 'timeline', record.id] });
    },
    onError: (error) => setMessage(error instanceof ApiError ? error.message : '依頼できませんでした'),
  });
  if (!canEdit) return null;
  return (
    <div className="card ai-card" style={{ marginTop: 24 }}>
      <div className="card-head">
        <Sparkles size={15} color="var(--brand)" />
        <h3>AI に頼む</h3>
        <select className="select" style={{ marginLeft: 'auto', width: 'auto', height: 26, fontSize: 12 }} value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="any">どれでも</option>
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
          <option value="gemini">Gemini</option>
        </select>
      </div>
      <div className="card-body" style={{ padding: 8 }}>
        {AI_PRESETS.filter((preset) => preset.objectKey === object.key).map((preset) => (
          <button key={preset.key} className="preset" disabled={request.isPending} onClick={() => request.mutate(preset.prompt)}><Zap /> {preset.label}</button>
        ))}
        <textarea className="textarea" style={{ minHeight: 64, marginTop: 6 }} placeholder="自由に頼む（この記録の内容が添えられます）" value={custom} onChange={(event) => setCustom(event.target.value)} />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn" disabled={!custom.trim() || request.isPending} onClick={() => request.mutate(custom)}><Bot /> 頼む</button>
          <Link to={path('/ai')} className="link" style={{ marginLeft: 'auto', fontSize: 12 }}>ランナー</Link>
        </div>
        {message && <p className="help" style={{ marginTop: 8 }}>{message}</p>}
      </div>
    </div>
  );
};

const RelatedTable = ({ object, records, relations }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle> }) => {
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const statusField = object.fields.find((field) => field.key === object.groupField);
  const leadField = object.fields.find((field) => field.key === 'severity' || field.key === 'priority');
  return (
    <table className="table">
      <tbody>
        {records.map((record) => (
          <tr key={record.id} className="clickable" onClick={() => navigate(path(`/o/${object.key}/${record.id}`))}>
            <td className="id">{identifierOf(object, record)}</td>
            <td className="primary">{titleOf(object, record)}</td>
            <td>{leadField && <FieldDisplay field={leadField} value={record.data[leadField.key]} relations={relations} />}</td>
            <td>{statusField && <Badge option={optionOf(statusField.config.options, record.data[statusField.key])} />}</td>
            <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const NotesTab = ({ record }: { record: RecordRow }) => {
  const { workspaceId, canEdit, members } = useWorkspace();
  const queryClient = useQueryClient();
  const notes = useQuery({ queryKey: [workspaceId, 'notes', record.id], queryFn: () => api<Note[]>(`/w/${workspaceId}/notes/${record.id}`) });
  const [editing, setEditing] = useState<Partial<Note> | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'notes', record.id] });
  const save = async () => {
    if (!editing) return;
    const body = { title: editing.title ?? '', body: editing.body ?? '' };
    if (editing.id) await api(`/w/${workspaceId}/notes/item/${editing.id}`, { method: 'PUT', body });
    else await api(`/w/${workspaceId}/notes/${record.id}`, { body });
    setEditing(null);
    await refresh();
  };
  const remove = async () => {
    if (!editing?.id || !window.confirm('このノートを消しますか？')) return;
    await api(`/w/${workspaceId}/notes/item/${editing.id}`, { method: 'DELETE' });
    setEditing(null);
    await refresh();
  };
  return (
    <>
      <div className="section-head" style={{ marginTop: 0 }}>
        <h2>ノート</h2>
        {canEdit && <div className="actions"><button className="btn" onClick={() => setEditing({ title: '', body: '' })}><Plus /> ノートを書く</button></div>}
      </div>
      {notes.data?.length === 0 && <Empty image="/reflex/security/firmware-file.svg" title="ノートはまだありません" />}
      <div className="card">
        {notes.data?.map((note) => (
          <div key={note.id} className="note-card" onClick={() => setEditing(note)}>
            <h4>{note.title || '（無題）'}</h4>
            <div className="subdued" style={{ fontSize: 13 }}>{note.body.slice(0, 140)}</div>
            <div className="subdued" style={{ fontSize: 12, marginTop: 4 }}>{members.find((member) => member.id === note.createdBy)?.name} · {fullDate(note.updatedAt)}</div>
          </div>
        ))}
      </div>
      {editing && (
        <Dialog
          title={editing.id ? 'ノート' : 'ノートを書く'}
          wide
          onClose={() => setEditing(null)}
          footer={
            canEdit ? (
              <>
                {editing.id && <button className="btn btn-ghost btn-danger" style={{ marginRight: 'auto' }} onClick={() => void remove()}>消す</button>}
                <button className="btn" onClick={() => setEditing(null)}>やめる</button>
                <button className="btn btn-primary" onClick={() => void save()}>保存</button>
              </>
            ) : undefined
          }
        >
          <input className="input" placeholder="題名" value={editing.title ?? ''} readOnly={!canEdit} onChange={(event) => setEditing({ ...editing, title: event.target.value })} />
          <textarea className="textarea mono" style={{ minHeight: 260, marginTop: 8 }} placeholder="Markdown で書けます" value={editing.body ?? ''} readOnly={!canEdit} onChange={(event) => setEditing({ ...editing, body: event.target.value })} />
        </Dialog>
      )}
    </>
  );
};

// 報告: 公開の期限までの日数（相手と調整している間だけ）
const DeadlineBadge = ({ record }: { record: RecordRow }) => {
  const deadline = record.data.deadline;
  if (typeof deadline !== 'string' || !(OPEN_REPORT_STATUSES as readonly string[]).includes(String(record.data.status))) return null;
  const left = daysBetween(new Date().toLocaleDateString('sv-SE'), deadline);
  if (left < 0) return <span className="badge danger">公開の期限を {-left} 日過ぎた</span>;
  return <span className={`badge ${left <= DEADLINE_SOON_DAYS ? 'warning' : 'neutral'}`}>公開の期限まで {left} 日</span>;
};

export const RecordDetailPage = () => {
  const { objectKey = '', recordId = '' } = useParams();
  const object = useObject(objectKey);
  const { workspaceId, members, objects, canEdit, path } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const favorites = useFavorites();
  const [tab, setTab] = useState<Tab>('overview');
  useEffect(() => setTab('overview'), [recordId]);
  const [comment, setComment] = useState('');
  const [dropping, setDropping] = useState(false);
  const [creatingTask, setCreatingTask] = useState<Record<string, unknown> | null>(null);
  const detail = useQuery({ queryKey: [workspaceId, 'record', recordId], queryFn: () => api<Detail>(`/w/${workspaceId}/records/${objectKey}/${recordId}`) });
  const timeline = useQuery({
    queryKey: [workspaceId, 'timeline', recordId],
    queryFn: () => api<Timeline>(`/w/${workspaceId}/timeline/${recordId}`),
    refetchInterval: (query) => (query.state.data?.jobs.some((job) => job.status === 'queued' || job.status === 'running') ? 3000 : false),
  });
  const automations = useQuery({ queryKey: [workspaceId, 'automations'], queryFn: () => api<Automation[]>(`/w/${workspaceId}/automations`) });
  const update = useUpdateRecord(objectKey);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId] });

  if (!object) return <div className="page">見つかりません</div>;
  if (detail.isError) return <div className="page"><Empty image="/reflex/security/scan.svg" title="記録が見つかりません" /></div>;
  if (!detail.data) return null;
  const { record, backlinks, relations } = detail.data;
  const longFields = object.fields.filter((field) => field.type === 'longText');
  const propFields = object.fields.filter((field) => field.key !== object.titleField && field.type !== 'longText');
  const statusField = object.fields.find((field) => field.key === object.groupField && field.type === 'select' && !isArtField(field));
  const leadField = object.fields.find((field) => field.key === 'severity' || field.key === 'priority');
  const taskObject = objects.find((candidate) => candidate.key === 'task');
  const taskLinkField = taskObject?.fields.find((field) => field.type === 'relation' && field.config.relationObject === object.key);
  const tasks = backlinks.filter((link) => link.objectKey === 'task');
  const otherBacklinks = objects
    .filter((candidate) => candidate.key !== 'task')
    .map((candidate) => ({ object: candidate, records: backlinks.filter((link) => link.objectKey === candidate.key) }))
    .filter((group) => group.records.length > 0);
  const manualAutomations = (automations.data ?? []).filter((automation) => automation.enabled && automation.trigger.type === 'manual' && automation.trigger.objectKey === object.key);
  const favorite = favorites.data?.find((item) => item.recordId === record.id);

  const save = (data: Record<string, unknown>) => update.mutate({ id: record.id, data }, { onError: (error) => toast.show(error instanceof ApiError ? error.message : '保存できませんでした') });
  const upload = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const form = new FormData();
      form.append('file', file);
      try {
        await api(`/w/${workspaceId}/files/${record.id}`, { form });
      } catch (error) {
        toast.show(error instanceof ApiError ? error.message : '添付できませんでした');
      }
    }
    void refresh();
  };
  const postComment = async () => {
    if (!comment.trim()) return;
    await api(`/w/${workspaceId}/comments/${record.id}`, { body: { body: comment } });
    setComment('');
    void refresh();
  };
  const remove = async () => {
    if (!window.confirm(`${identifierOf(object, record)} をごみ箱に入れますか？（ごみ箱から戻せます）`)) return;
    await api(`/w/${workspaceId}/records/${object.key}/${record.id}`, { method: 'DELETE' });
    await refresh();
    navigate(path(`/o/${object.key}`));
  };
  const toggleFavorite = async () => {
    if (favorite) await api(`/w/${workspaceId}/favorites/${favorite.id}`, { method: 'DELETE' });
    else await api(`/w/${workspaceId}/favorites`, { body: { recordId: record.id } });
    await queryClient.invalidateQueries({ queryKey: [workspaceId, 'favorites'] });
  };
  const runAutomation = async (automation: Automation) => {
    const result = await api<{ status: string; detail: string }>(`/w/${workspaceId}/automations/${automation.id}/run`, { body: { recordId: record.id } });
    toast.show(`「${automation.name}」: ${result.status === 'succeeded' ? '完了' : result.status === 'skipped' ? '条件に合わず飛ばした' : '失敗'} ${result.detail}`);
    void refresh();
  };

  const memberName = (id: string | null) => members.find((member) => member.id === id)?.name ?? '不明';
  const entries = [
    ...(timeline.data?.events ?? []).map((event) => ({ at: event.createdAt, kind: 'event' as const, event })),
    ...(timeline.data?.comments ?? []).map((item) => ({ at: item.createdAt, kind: 'comment' as const, comment: item })),
  ].sort((left, right) => right.at.localeCompare(left.at));
  const pendingJobs = (timeline.data?.jobs ?? []).filter((job) => job.status === 'queued' || job.status === 'running');
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'overview', label: '概要' },
    { key: 'activity', label: '動き', count: timeline.data?.comments.length },
    ...(object.key === 'task' ? [] : [{ key: 'tasks' as const, label: '作業', count: tasks.length }]),
    { key: 'notes', label: 'ノート' },
    { key: 'files', label: 'ファイル', count: timeline.data?.files.length },
  ];

  return (
    <div className="page">
      <div className="breadcrumb">
        <Link to={path(`/o/${object.key}`)}>{object.labelPlural}</Link> / <span className="mono">{identifierOf(object, record)}</span>
      </div>
      {object.key === 'target' && (
        <div className="device-hero">
          <img src={deviceArt(record.data.kind)} alt="" />
          <div className="device-meta">
            <span className="device-kind">{optionOf(object.fields.find((field) => field.key === 'kind')?.config.options, record.data.kind)?.label ?? '種類が未設定'}</span>
            <span className="muted">{[record.data.vendor, record.data.model].filter(Boolean).join(' ')}</span>
            {Boolean(record.data.firmwareVersion) && <span className="mono muted">firmware {String(record.data.firmwareVersion)}</span>}
          </div>
        </div>
      )}
      <div className="page-head" style={{ marginTop: 4 }}>
        <div className="grow">
          <input
            key={`${record.id}-${String(record.data[object.titleField] ?? '')}`}
            className="page-title"
            style={{ border: 'none', outline: 'none', width: '100%', background: 'transparent', padding: 0 }}
            defaultValue={String(record.data[object.titleField] ?? '')}
            readOnly={!canEdit}
            onBlur={(event) => {
              const value = event.target.value.trim();
              if (value && value !== record.data[object.titleField]) save({ [object.titleField]: value });
            }}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          <div className="row" style={{ marginTop: 6 }}>
            {statusField && <Badge option={optionOf(statusField.config.options, record.data[statusField.key])} />}
            {leadField && <Badge option={optionOf(leadField.config.options, record.data[leadField.key])} />}
            {object.key === 'report' && <DeadlineBadge record={record} />}
            <span className="subdued" style={{ fontSize: 13 }}>更新 {fullDate(record.updatedAt)}</span>
          </div>
        </div>
        <div className="actions">
          <button className="btn btn-ghost icon-btn" title="お気に入り" onClick={() => void toggleFavorite()}><Star fill={favorite ? '#f5b400' : 'none'} color={favorite ? '#f5b400' : undefined} /></button>
          {canEdit && manualAutomations.length > 0 && (
            <Popover align="right" trigger={(toggle) => <button className="btn" onClick={toggle}><Play /> 実行</button>}>
              {(close) => (
                <>
                  <h4>自動化を実行</h4>
                  {manualAutomations.map((automation) => (
                    <div key={automation.id} className="check-row" onClick={() => { close(); void runAutomation(automation); }}><Workflow size={14} /> {automation.name}</div>
                  ))}
                </>
              )}
            </Popover>
          )}
          {object.key === 'project' && <a className="btn" href={`/api/w/${workspaceId}/reports/${record.id}`}><FileDown /> 報告書の下書き</a>}
          {canEdit && <button className="btn btn-ghost icon-btn btn-danger" onClick={() => void remove()} title="ごみ箱へ"><Trash2 /></button>}
        </div>
      </div>

      <div className="tabs">
        {tabs.map((item) => (
          <button key={item.key} className={`tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>
            {item.label} {item.count ? <span className="count">{item.count}</span> : null}
          </button>
        ))}
      </div>

      <div className="detail-grid">
        <div>
          {tab === 'overview' && (
            <>
              {longFields.map((field) => <LongField key={`${record.id}-${field.key}`} field={field} value={record.data[field.key]} editable={canEdit} onSave={(value) => save({ [field.key]: value })} />)}
              {otherBacklinks.map((group) => (
                <div key={group.object.key}>
                  <div className="section-head"><h2>{group.object.labelPlural}</h2><span className="subdued">{group.records.length}</span></div>
                  <RelatedTable object={group.object} records={group.records} relations={relations} />
                </div>
              ))}
            </>
          )}

          {tab === 'activity' && (
            <>
              {canEdit && (
                <div className="composer" style={{ marginBottom: 24 }}>
                  <textarea className="textarea" placeholder="コメントを書く（⌘Enter で送る）" value={comment} onChange={(event) => setComment(event.target.value)}
                    onKeyDown={(event) => (event.metaKey || event.ctrlKey) && event.key === 'Enter' && void postComment()} />
                  <footer><button className="btn btn-primary" disabled={!comment.trim()} onClick={() => void postComment()}>送る</button></footer>
                </div>
              )}
              <div className="timeline">
                {pendingJobs.map((job) => (
                  <div key={job.id} className="tl-item">
                    <span className="tl-icon brand"><Bot /></span>
                    <div><div className="tl-title">AI の依頼を{job.status === 'queued' ? 'ランナー待ち' : '処理中'}</div><div className="tl-time">{fullDate(job.createdAt)}</div></div>
                  </div>
                ))}
                {entries.map((entry) =>
                  entry.kind === 'event' ? (
                    <div key={entry.event.id} className="tl-item">
                      <span className="tl-icon">{entry.event.actorKind === 'automation' ? <Workflow /> : entry.event.actorKind === 'runner' ? <Bot /> : entry.event.type === 'file.uploaded' ? <Paperclip /> : <Pencil />}</span>
                      <div>
                        <div className="tl-title">{entry.event.actorKind === 'automation' ? '自動化' : entry.event.actorKind === 'runner' ? 'AI ランナー' : memberName(entry.event.actorUserId)} が{describeEvent(entry.event, object)}</div>
                        <div className="tl-time">{fullDate(entry.event.createdAt)}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={entry.comment.id} className="tl-item">
                      <span className={`tl-icon ${entry.comment.authorKind === 'ai' ? 'brand' : ''}`}>{entry.comment.authorKind === 'ai' ? <Sparkles /> : entry.comment.authorKind === 'automation' ? <Workflow /> : <MessageSquare />}</span>
                      <div>
                        <div className="tl-title">
                          {entry.comment.authorKind === 'ai' ? `AI（${memberName(entry.comment.authorUserId)} の依頼）` : entry.comment.authorKind === 'automation' ? '自動化' : memberName(entry.comment.authorUserId)}
                        </div>
                        <div className="tl-time">{fullDate(entry.comment.createdAt)}</div>
                        <div className={`tl-body markdown ${entry.comment.authorKind === 'ai' ? 'ai' : ''}`}><Md>{entry.comment.body}</Md></div>
                      </div>
                    </div>
                  ),
                )}
              </div>
            </>
          )}

          {tab === 'tasks' && (
            <>
              <div className="section-head" style={{ marginTop: 0 }}>
                <h2>作業</h2>
                {canEdit && taskLinkField && <div className="actions"><button className="btn" onClick={() => setCreatingTask({ [taskLinkField.key]: record.id, status: 'todo' })}><Plus /> 作業を足す</button></div>}
              </div>
              {tasks.length && taskObject ? <RelatedTable object={taskObject} records={tasks} relations={relations} /> : <Empty image="/reflex/tools/logic-analyzer.svg" title="つながった作業はありません" />}
            </>
          )}

          {tab === 'notes' && <NotesTab record={record} />}

          {tab === 'files' && (
            <>
              <div className="section-head" style={{ marginTop: 0 }}><h2>証拠のファイル</h2></div>
              {timeline.data?.files.map((file) => (
                <div key={file.id} className="file-row">
                  <FileText size={16} className="muted" />
                  <span style={{ color: 'var(--text-strong)', fontWeight: 500 }}>{file.name}</span>
                  <span className="subdued">{formatSize(file.size)}</span>
                  <span className="mono subdued" title={`SHA-256 ${file.sha256}`}>sha256:{file.sha256.slice(0, 16)}</span>
                  <span className="subdued" style={{ marginLeft: 'auto' }}>{fullDate(file.createdAt)}</span>
                  <a className="btn btn-ghost icon-btn" href={`/api/w/${workspaceId}/files/download/${file.id}`} title="ダウンロード"><Download /></a>
                </div>
              ))}
              {canEdit && (
                <label className={`dropzone ${dropping ? 'over' : ''}`}
                  onDragOver={(event: DragEvent) => { event.preventDefault(); setDropping(true); }}
                  onDragLeave={() => setDropping(false)}
                  onDrop={(event: DragEvent) => { event.preventDefault(); setDropping(false); void upload(event.dataTransfer.files); }}>
                  ダンプ・ログ・写真をここに落とす（SHA-256 を記録します）
                  <input type="file" multiple hidden onChange={(event) => void upload(event.target.files)} />
                </label>
              )}
            </>
          )}
        </div>

        <aside className="detail-side">
          <div className="section-head" style={{ marginTop: 0 }}><h2>詳細</h2></div>
          <div className="kv">
            {propFields.map((field) => (
              <PropertyRow key={field.key} field={field} value={record.data[field.key]} relations={relations} editable={canEdit} onChange={(value) => save({ [field.key]: value })} />
            ))}
            <div className="k">ID</div><div className="v mono">{identifierOf(object, record)}</div>
            <div className="k">作成</div><div className="v subdued">{fullDate(record.createdAt)}</div>
          </div>
          <AiCard record={record} object={object} />
        </aside>
      </div>
      {creatingTask && <CreateRecordDialog objectKey="task" initial={creatingTask} onClose={() => setCreatingTask(null)} />}
      {toast.node}
    </div>
  );
};
