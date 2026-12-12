import { AI_PRESETS, type FieldDefinition, type ObjectDefinition } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Download, FileDown, Paperclip, Pencil, Sparkles, Trash2, Workflow, Zap } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { PropertyRow } from '../fields';
import { deviceArt, fullDate, identifierOf, Md, objectIcon, Toast, useToast } from '../ui';
import { RecordRowView, useUpdateRecord } from './RecordList';

type Detail = { record: RecordRow; backlinks: RecordRow[]; relations: Record<string, RelationTitle> };
type TimelineEvent = { id: string; type: string; actorKind: string; actorUserId: string | null; payload: Record<string, unknown> & { changed?: string[]; after?: Record<string, unknown> }; createdAt: string };
type Comment = { id: string; authorKind: 'user' | 'ai' | 'automation'; authorUserId: string | null; aiJobId: string | null; body: string; createdAt: string };
type FileRow = { id: string; name: string; mime: string; size: number; sha256: string; createdAt: string };
type Job = { id: string; provider: string; usedProvider: string | null; status: string; error: string | null; createdAt: string };
type Timeline = { events: TimelineEvent[]; comments: Comment[]; files: FileRow[]; jobs: Job[] };

const formatSize = (size: number) => (size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`);

const LongField = ({ field, value, editable, onSave }: { field: FieldDefinition; value: unknown; editable: boolean; onSave: (value: string | null) => void }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value ?? ''));
  const text = String(value ?? '');
  return (
    <div className="long-field">
      <h3>
        {field.label}
        {editable && !editing && (
          <button className="btn btn-ghost icon-btn" style={{ height: 20 }} onClick={() => { setDraft(text); setEditing(true); }} title="編集">
            <Pencil size={12} />
          </button>
        )}
      </h3>
      {editing ? (
        <div className="stack">
          <textarea className="textarea mono" autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} />
          <div className="row">
            <button className="btn btn-primary" onClick={() => { onSave(draft.trim() ? draft : null); setEditing(false); }}>保存</button>
            <button className="btn btn-ghost" onClick={() => setEditing(false)}>やめる</button>
            <span className="faint" style={{ fontSize: 12 }}>Markdown が使えます</span>
          </div>
        </div>
      ) : text ? (
        <div className="markdown" onDoubleClick={() => editable && (setDraft(text), setEditing(true))}>
          <Md>{text}</Md>
        </div>
      ) : (
        <div className="markdown faint" onClick={() => editable && (setDraft(''), setEditing(true))}>
          {editable ? 'クリックして書く…' : '—'}
        </div>
      )}
    </div>
  );
};

const describeEvent = (event: TimelineEvent, object: ObjectDefinition): string => {
  switch (event.type) {
    case 'record.created':
      return '作成しました';
    case 'record.updated':
      return `${(event.payload.changed ?? []).map((key) => object.fields.find((field) => field.key === key)?.label ?? key).join('・')} を変更`;
    case 'file.uploaded':
      return `ファイル「${String(event.payload.name ?? '')}」を添付`;
    case 'ai.completed':
      return `AI の依頼が${event.payload.status === 'succeeded' ? '完了' : '失敗'}`;
    default:
      return event.type;
  }
};

const AiPanel = ({ record, object }: { record: RecordRow; object: ObjectDefinition }) => {
  const { workspaceId, canEdit, path } = useWorkspace();
  const queryClient = useQueryClient();
  const [custom, setCustom] = useState('');
  const [provider, setProvider] = useState('any');
  const [message, setMessage] = useState<string | null>(null);
  const presets = AI_PRESETS.filter((preset) => preset.objectKey === object.key);
  const request = useMutation({
    mutationFn: (prompt: string) => api(`/w/${workspaceId}/ai-jobs`, { body: { recordId: record.id, provider, prompt, writeBack: { type: 'comment' } } }),
    onSuccess: () => {
      setMessage('依頼しました。あなたの AI ランナーが処理すると、下のコメントに届きます。');
      setCustom('');
      void queryClient.invalidateQueries({ queryKey: [workspaceId, 'timeline', record.id] });
    },
    onError: (error) => setMessage(error instanceof ApiError ? error.message : '依頼できませんでした'),
  });
  if (!canEdit) return null;
  return (
    <div className="ai-panel">
      <h3>
        <Sparkles size={14} color="var(--accent)" /> AI に頼む
        <select className="select" style={{ marginLeft: 'auto', width: 'auto', height: 24, padding: '0 6px', fontSize: 12 }} value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="any">どれでも</option>
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
          <option value="gemini">Gemini</option>
        </select>
      </h3>
      <div className="presets">
        {presets.map((preset) => (
          <button key={preset.key} className="btn btn-ghost" disabled={request.isPending} onClick={() => request.mutate(preset.prompt)}>
            <Zap /> {preset.label}
          </button>
        ))}
      </div>
      <textarea className="textarea" style={{ minHeight: 64, marginTop: 8 }} placeholder="自由に頼む（この記録の内容が添えられます）" value={custom} onChange={(event) => setCustom(event.target.value)} />
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn" disabled={!custom.trim() || request.isPending} onClick={() => request.mutate(custom)}>
          <Bot /> 頼む
        </button>
        <Link to={path('/ai')} className="faint" style={{ fontSize: 12, marginLeft: 'auto' }}>ランナーの設定</Link>
      </div>
      {message && <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>{message}</p>}
    </div>
  );
};

export const RecordDetailPage = () => {
  const { objectKey = '', recordId = '' } = useParams();
  const object = useObject(objectKey);
  const { workspaceId, members, objects, canEdit, path } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [dropping, setDropping] = useState(false);
  const detail = useQuery({ queryKey: [workspaceId, 'record', recordId], queryFn: () => api<Detail>(`/w/${workspaceId}/records/${objectKey}/${recordId}`) });
  const timeline = useQuery({
    queryKey: [workspaceId, 'timeline', recordId],
    queryFn: () => api<Timeline>(`/w/${workspaceId}/timeline/${recordId}`),
    // 処理中の AI の依頼があるあいだは見に行く
    refetchInterval: (query) => (query.state.data?.jobs.some((job) => job.status === 'queued' || job.status === 'running') ? 3000 : false),
  });
  const update = useUpdateRecord(objectKey);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId] });

  if (!object) return <div className="page">見つかりません</div>;
  if (detail.isError) return <div className="page">記録が見つかりません</div>;
  if (!detail.data) return null;
  const { record, backlinks, relations } = detail.data;
  const Icon = objectIcon(object);
  const titleField = object.fields.find((field) => field.key === object.titleField);
  const longFields = object.fields.filter((field) => field.type === 'longText');
  const propFields = object.fields.filter((field) => field.key !== object.titleField && field.type !== 'longText');

  const save = (data: Record<string, unknown>) =>
    update.mutate({ id: record.id, data }, { onError: (error) => toast.show(error instanceof ApiError ? error.message : '保存できませんでした') });

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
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
    if (!window.confirm(`${identifierOf(object, record)} を消しますか？`)) return;
    await api(`/w/${workspaceId}/records/${object.key}/${record.id}`, { method: 'DELETE' });
    await refresh();
    navigate(path(`/o/${object.key}`));
  };

  const memberName = (id: string | null) => members.find((member) => member.id === id)?.name ?? '不明';
  const entries = [
    ...(timeline.data?.events ?? []).map((event) => ({ at: event.createdAt, kind: 'event' as const, event })),
    ...(timeline.data?.comments ?? []).map((item) => ({ at: item.createdAt, kind: 'comment' as const, comment: item })),
  ].sort((left, right) => left.at.localeCompare(right.at));
  const pendingJobs = (timeline.data?.jobs ?? []).filter((job) => job.status === 'queued' || job.status === 'running');
  const backlinkGroups = objects
    .map((candidate) => ({ object: candidate, records: backlinks.filter((link) => link.objectKey === candidate.key) }))
    .filter((group) => group.records.length > 0);

  return (
    <>
      <div className="topbar">
        <h1>
          <Link to={path(`/o/${object.key}`)} className="row muted">
            <Icon size={15} /> {object.labelPlural}
          </Link>
          <span className="faint">/</span>
          <span className="mono">{identifierOf(object, record)}</span>
        </h1>
        <span className="spacer" />
        {object.key === 'project' && (
          <a className="btn" href={`/api/w/${workspaceId}/reports/${record.id}`}>
            <FileDown /> 報告書の下書き（.md）
          </a>
        )}
        {canEdit && (
          <button className="btn btn-ghost icon-btn btn-danger" onClick={remove} title="消す">
            <Trash2 />
          </button>
        )}
      </div>
      <div className="detail">
        <div className="detail-main">
          <div className="page">
            {object.key === 'target' && (
              <div className="hero-art">
                <img src={deviceArt(record.data.kind)} alt="" />
                <div>
                  <div className="muted">{[record.data.vendor, record.data.model].filter(Boolean).join(' ')}</div>
                  <div className="mono">{record.data.firmwareVersion ? `firmware ${String(record.data.firmwareVersion)}` : ''}</div>
                </div>
              </div>
            )}
            <input
              key={`${record.id}-${String(record.data[object.titleField] ?? '')}`}
              className="title-input"
              defaultValue={String(record.data[object.titleField] ?? '')}
              readOnly={!canEdit}
              placeholder={titleField?.label}
              onBlur={(event) => {
                const value = event.target.value.trim();
                if (value && value !== record.data[object.titleField]) save({ [object.titleField]: value });
              }}
              onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
            />
            {longFields.map((field) => (
              <LongField key={`${record.id}-${field.key}`} field={field} value={record.data[field.key]} editable={canEdit} onSave={(value) => save({ [field.key]: value })} />
            ))}

            {backlinkGroups.map((group) => (
              <div key={group.object.key}>
                <div className="section-title">
                  つながっている{group.object.labelPlural} <span className="faint">{group.records.length}</span>
                </div>
                <div className="backlinks">
                  {group.records.map((link) => (
                    <RecordRowView key={link.id} object={group.object} record={link} relations={relations} onOpen={() => navigate(path(`/o/${group.object.key}/${link.id}`))} />
                  ))}
                </div>
              </div>
            ))}

            <div className="section-title">
              <Paperclip size={13} /> 証拠のファイル <span className="faint">{timeline.data?.files.length ?? 0}</span>
            </div>
            <div className="files">
              {timeline.data?.files.map((file) => (
                <div key={file.id} className="file">
                  <Paperclip size={13} className="muted" />
                  <span>{file.name}</span>
                  <span className="faint">{formatSize(file.size)}</span>
                  <span className="mono faint" title={`SHA-256 ${file.sha256}`}>sha256:{file.sha256.slice(0, 12)}</span>
                  <a className="btn btn-ghost icon-btn" style={{ marginLeft: 'auto' }} href={`/api/w/${workspaceId}/files/download/${file.id}`} title="ダウンロード">
                    <Download />
                  </a>
                </div>
              ))}
              {canEdit && (
                <label
                  className={`dropzone ${dropping ? 'over' : ''}`}
                  onDragOver={(event: DragEvent) => { event.preventDefault(); setDropping(true); }}
                  onDragLeave={() => setDropping(false)}
                  onDrop={(event: DragEvent) => { event.preventDefault(); setDropping(false); void upload(event.dataTransfer.files); }}
                >
                  ダンプ・ログ・写真をここに落とす（SHA-256 を記録します）
                  <input type="file" multiple hidden onChange={(event) => void upload(event.target.files)} />
                </label>
              )}
            </div>

            <div className="section-title">動き</div>
            <div className="timeline">
              {entries.map((entry) =>
                entry.kind === 'event' ? (
                  <div key={entry.event.id} className="timeline-event">
                    {entry.event.actorKind === 'automation' ? <Workflow /> : entry.event.actorKind === 'runner' ? <Bot /> : <span className="avatar" style={{ width: 16, height: 16, fontSize: 9 }}>{memberName(entry.event.actorUserId).slice(0, 1)}</span>}
                    <span>
                      {entry.event.actorKind === 'automation' ? '自動化' : entry.event.actorKind === 'runner' ? 'AI ランナー' : memberName(entry.event.actorUserId)} が{describeEvent(entry.event, object)}
                    </span>
                    <span className="faint">· {fullDate(entry.event.createdAt)}</span>
                  </div>
                ) : (
                  <div key={entry.comment.id} className={`comment ${entry.comment.authorKind === 'ai' ? 'ai' : ''}`}>
                    <header>
                      {entry.comment.authorKind === 'ai' ? (
                        <><img src="/probe/simple-light.svg" alt="" width={18} /> <strong>AI</strong> <span className="faint">（{memberName(entry.comment.authorUserId)} の依頼）</span></>
                      ) : entry.comment.authorKind === 'automation' ? (
                        <><Workflow size={14} /> <strong>自動化</strong></>
                      ) : (
                        <><span className="avatar">{memberName(entry.comment.authorUserId).slice(0, 1)}</span> <strong>{memberName(entry.comment.authorUserId)}</strong></>
                      )}
                      <span className="faint" style={{ marginLeft: 'auto' }}>{fullDate(entry.comment.createdAt)}</span>
                    </header>
                    <div className="markdown">
                      <Md>{entry.comment.body}</Md>
                    </div>
                  </div>
                ),
              )}
              {pendingJobs.map((job) => (
                <div key={job.id} className="timeline-event">
                  <Bot />
                  <span>AI の依頼を{job.status === 'queued' ? 'ランナー待ち' : '処理中'}（{job.provider === 'any' ? 'どれでも' : job.provider}）</span>
                  <span className={`status-pill ${job.status}`}>{job.status}</span>
                </div>
              ))}
              {(timeline.data?.jobs ?? []).filter((job) => job.status === 'failed').slice(-1).map((job) => (
                <div key={job.id} className="timeline-event" style={{ color: 'var(--tone-red)' }}>
                  <Bot /> 最後の AI の依頼は失敗: {job.error?.slice(0, 160)}
                </div>
              ))}
              {canEdit && (
                <div className="composer">
                  <textarea
                    className="textarea"
                    placeholder="コメントを書く（⌘Enter で送る）"
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    onKeyDown={(event) => (event.metaKey || event.ctrlKey) && event.key === 'Enter' && void postComment()}
                  />
                  <footer>
                    <button className="btn btn-primary" disabled={!comment.trim()} onClick={() => void postComment()}>送る</button>
                  </footer>
                </div>
              )}
            </div>
          </div>
        </div>
        <aside className="detail-side">
          {propFields.map((field) => (
            <PropertyRow
              key={field.key}
              field={field}
              value={record.data[field.key]}
              relations={relations}
              editable={canEdit}
              onChange={(value) => save({ [field.key]: value })}
            />
          ))}
          <div className="prop">
            <span>作成</span>
            <span className="muted" style={{ fontSize: 12 }}>{fullDate(record.createdAt)}</span>
          </div>
          <div className="prop">
            <span>更新</span>
            <span className="muted" style={{ fontSize: 12 }}>{fullDate(record.updatedAt)}</span>
          </div>
          <AiPanel record={record} object={object} />
        </aside>
      </div>
      <Toast message={toast.message} onDone={toast.clear} />
    </>
  );
};

