import { type AutomationTrigger, type FieldDefinition, type ObjectDefinition } from '@bench/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Download, FileText, MessageSquare, Paperclip, Pencil, Play, Plus, Sparkles, Trash2, Workflow } from 'lucide-react';
import { useEffect, useState, type DragEvent, type MouseEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type RecordRow, type RelationTitle } from '../api';
import { useObject, useWorkspace } from '../context';
import { t } from '../i18n';
import { FieldDisplay, isArtField, PropertyRow } from '../fields';
import { Badge, deviceArt, Empty, fullDate, identifierOf, Md, optionOf, Popover, shortDate, titleOf, useToast } from '../ui';
import { ProjectSummary } from '../projects';
import { CreateRecordDialog, LinearBoard, useUpdateRecord } from './RecordList';

type Detail = { record: RecordRow; backlinks: RecordRow[]; relations: Record<string, RelationTitle> };
type TimelineEvent = { id: string; type: string; actorKind: string; actorUserId: string | null; payload: Record<string, unknown> & { changed?: string[]; restored?: boolean }; createdAt: string };
type Comment = { id: string; authorKind: 'user' | 'ai' | 'automation'; authorUserId: string | null; body: string; createdAt: string };
type FileRow = { id: string; name: string; size: number; sha256: string; createdAt: string };
type Timeline = { events: TimelineEvent[]; comments: Comment[]; files: FileRow[] };
type Automation = { id: string; name: string; enabled: boolean; trigger: AutomationTrigger };
type Tab = 'overview' | 'activity' | 'tasks' | 'files' | `children:${string}`;

const formatSize = (size: number) => (size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB`);

const LongField = ({ field, value, editable, onSave }: { field: FieldDefinition; value: unknown; editable: boolean; onSave: (value: string | null) => void }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const text = String(value ?? '');
  const start = () => { setDraft(text); setEditing(true); };
  const save = () => { onSave(draft.trim() ? draft : null); setEditing(false); };
  // 本文のどこを押しても書き始められる。リンクを押したときと、文字を選んでいるときは除く
  const startFromClick = (event: MouseEvent) => {
    if (!editable || (event.target as HTMLElement).closest('a')) return;
    if (window.getSelection()?.toString()) return;
    start();
  };
  return (
    <div className="long-field">
      <h3>{field.label}</h3>
      {editing ? (
        <div className="stack">
          <textarea className="textarea mono" autoFocus rows={Math.min(32, Math.max(6, draft.split('\n').length + 2))} value={draft} onChange={(event) => setDraft(event.target.value)}
            onFocus={(event) => { const end = event.currentTarget.value.length; event.currentTarget.setSelectionRange(end, end); }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') save();
              if (event.key === 'Escape') { event.stopPropagation(); setEditing(false); }
            }} />
          <div className="row">
            <button className="btn btn-primary" onClick={save}>{t('保存')}</button>
            <button className="btn" onClick={() => setEditing(false)}>{t('やめる')}</button>
            <span className="help">{t('⌘Enter で保存・Esc でやめる。Markdown が使えます')}</span>
          </div>
        </div>
      ) : (
        <div className={`markdown ${editable ? 'editable' : ''}`} onClick={startFromClick}>
          {text ? <Md>{text}</Md> : <span className="placeholder">{editable ? t('クリックして書く…') : '—'}</span>}
        </div>
      )}
    </div>
  );
};

const describeEvent = (event: TimelineEvent, object: ObjectDefinition): string => {
  switch (event.type) {
    case 'record.created':
      return t('{object}を作成', { object: object.labelSingular });
    case 'record.updated':
      return t('{fields}を変更', { fields: (event.payload.changed ?? []).map((key) => object.fields.find((field) => field.key === key)?.label ?? key).join(t('・')) });
    case 'record.restored':
      return t('ゴミ箱から戻した');
    case 'file.uploaded':
      return t('「{name}」を添付', { name: String(event.payload.name ?? '') });
    default:
      return event.type;
  }
};

const RelatedTable = ({ object, records, relations }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle> }) => {
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const statusField = object.fields.find((field) => field.key === object.groupField);
  const leadField = object.fields.find((field) => field.key === 'severity' || field.key === 'priority');
  // 機器は型番とファームの版が見分けの決め手なので、表にも出す
  const extraFields = object.key === 'target' ? object.fields.filter((field) => field.key === 'model' || field.key === 'firmwareVersion') : [];
  const sorted = [...records].sort((left, right) => left.number - right.number);
  return (
    <table className="table">
      <tbody>
        {sorted.map((record) => (
          <tr key={record.id} data-record-id={record.id} className="clickable" onClick={() => navigate(path(`/o/${object.key}/${record.id}`))}>
            <td className="id">{identifierOf(object, record)}</td>
            <td className="primary">{titleOf(object, record)}</td>
            {extraFields.map((field) => <td key={field.key} className={field.key === 'firmwareVersion' ? 'mono subdued' : 'subdued'}>{String(record.data[field.key] ?? '—')}</td>)}
            <td>{leadField && <FieldDisplay field={leadField} value={record.data[leadField.key]} relations={relations} />}</td>
            <td>{statusField && <Badge option={optionOf(statusField.config.options, record.data[statusField.key])} />}</td>
            <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const RecordDetailPage = () => {
  const { objectKey = '', recordId = '' } = useParams();
  const object = useObject(objectKey);
  const { workspaceId, members, objects, canEdit, path } = useWorkspace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('overview');
  useEffect(() => setTab('overview'), [recordId]);
  const [comment, setComment] = useState('');
  const [dropping, setDropping] = useState(false);
  const [creating, setCreating] = useState<{ objectKey: string; initial: Record<string, unknown> } | null>(null);
  const detail = useQuery({ queryKey: [workspaceId, 'record', recordId], queryFn: () => api<Detail>(`/w/${workspaceId}/records/${objectKey}/${recordId}`) });
  const timeline = useQuery({
    queryKey: [workspaceId, 'timeline', recordId],
    queryFn: () => api<Timeline>(`/w/${workspaceId}/timeline/${recordId}`),
  });
  const automations = useQuery({ queryKey: [workspaceId, 'automations'], queryFn: () => api<Automation[]>(`/w/${workspaceId}/automations`) });
  const update = useUpdateRecord(objectKey);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId] });

  if (!object) return <div className="page">{t('見つかりません')}</div>;
  if (detail.isError) return <div className="page"><Empty image="/reflex/security/scan.svg" title={t('記録が見つかりません')} /></div>;
  if (!detail.data) return null;
  const { record, backlinks, relations } = detail.data;
  // 機器・所見・作業の画面では、上の道しるべを属する案件にする（案件へ戻りやすく）
  const parentProject = object.key !== 'project' && typeof record.data.project === 'string' ? relations[record.data.project] : undefined;
  const longFields = object.fields.filter((field) => field.type === 'longText');
  const propFields = object.fields.filter((field) => field.key !== object.titleField && field.type !== 'longText');
  const statusField = object.fields.find((field) => field.key === object.groupField && field.type === 'select' && !isArtField(field));
  const leadField = object.fields.find((field) => field.key === 'severity' || field.key === 'priority');
  const taskObject = objects.find((candidate) => candidate.key === 'task');
  const taskLinkField = taskObject?.fields.find((field) => field.type === 'relation' && field.config.relationObject === object.key);
  const tasks = backlinks.filter((link) => link.objectKey === 'task');
  // この記録につながる種類（案件なら対象機器・所見）。0 件でも出して、ここから足せるようにする
  const linksTo = (candidate: ObjectDefinition) => candidate.fields.some((field) => field.type === 'relation' && field.config.relationObject === object.key);
  const otherBacklinks = objects
    .filter((candidate) => candidate.key !== 'task' && candidate.key !== object.key)
    .map((candidate) => ({ object: candidate, records: backlinks.filter((link) => link.objectKey === candidate.key) }))
    .filter((group) => group.records.length > 0 || (canEdit && linksTo(group.object)));
  // ここから足すときの初期値: この記録につなぎ、この記録がつながっている先（案件など）も引き継ぐ
  const presetFor = (child: ObjectDefinition): Record<string, unknown> => {
    const initial: Record<string, unknown> = {};
    for (const field of child.fields) {
      if (field.type !== 'relation') continue;
      const target = field.config.relationObject;
      if (target === object.key) { initial[field.key] = record.id; continue; }
      const own = object.fields.find((candidate) => candidate.type === 'relation' && candidate.config.relationObject === target);
      if (own && record.data[own.key]) initial[field.key] = record.data[own.key];
    }
    return initial;
  };
  const startChild = (child: ObjectDefinition, extra: Record<string, unknown> = {}) => setCreating({ objectKey: child.key, initial: { ...presetFor(child), ...extra } });
  const manualAutomations = (automations.data ?? []).filter((automation) => automation.enabled && automation.trigger.type === 'manual' && automation.trigger.objectKey === object.key);

  const save = (data: Record<string, unknown>) => update.mutate({ id: record.id, data }, { onError: (error) => toast.show(error instanceof ApiError ? error.message : t('保存できませんでした')) });
  const upload = async (files: FileList | null) => {
    for (const file of Array.from(files ?? [])) {
      const form = new FormData();
      form.append('file', file);
      try {
        await api(`/w/${workspaceId}/files/${record.id}`, { form });
      } catch (error) {
        toast.show(error instanceof ApiError ? error.message : t('添付できませんでした'));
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
    if (!window.confirm(t('{id} をゴミ箱に移しますか？（30 日たつと完全に消えます。それまではゴミ箱から戻せます）', { id: identifierOf(object, record) }))) return;
    await api(`/w/${workspaceId}/records/${object.key}/${record.id}`, { method: 'DELETE' });
    await refresh();
    navigate(path(`/o/${object.key}`));
  };
  const runAutomation = async (automation: Automation) => {
    const result = await api<{ status: string; detail: string }>(`/w/${workspaceId}/automations/${automation.id}/run`, { body: { recordId: record.id } });
    toast.show(t('「{name}」: {status} {detail}', { name: automation.name, status: result.status === 'succeeded' ? t('完了') : result.status === 'skipped' ? t('条件に合わず飛ばした') : t('失敗'), detail: result.detail }));
    void refresh();
  };

  const memberName = (id: string | null) => members.find((member) => member.id === id)?.name ?? t('不明');
  const entries = [
    ...(timeline.data?.events ?? []).map((event) => ({ at: event.createdAt, kind: 'event' as const, event })),
    ...(timeline.data?.comments ?? []).map((item) => ({ at: item.createdAt, kind: 'comment' as const, comment: item })),
  ].sort((left, right) => right.at.localeCompare(left.at));
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'overview', label: t('概要') },
    // つながる種類ごとにタブを出す（対象機器なら所見、案件なら対象機器・所見）
    ...otherBacklinks.map((group) => ({ key: `children:${group.object.key}` as const, label: group.object.labelPlural, count: group.records.length })),
    ...(object.key === 'task' ? [] : [{ key: 'tasks' as const, label: t('作業'), count: tasks.length }]),
    { key: 'activity', label: t('動き'), count: timeline.data?.comments.length },
    { key: 'files', label: t('ファイル'), count: timeline.data?.files.length },
  ];

  return (
    <div className="page">
      <div className="breadcrumb">
        {parentProject
          ? <><Link to={path(`/o/project/${parentProject.id}`)}>{parentProject.title}</Link> / </>
          : <><Link to={path(`/o/${object.key}`)}>{object.labelPlural}</Link> / </>}
        <span className="mono">{identifierOf(object, record)}</span>
      </div>
      {object.key === 'target' && (
        <div className="device-hero">
          <img src={deviceArt(record.data.kind)} alt="" />
          <div className="device-meta">
            <span className="device-kind">{optionOf(object.fields.find((field) => field.key === 'kind')?.config.options, record.data.kind)?.label ?? t('種類が未設定')}</span>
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
            <span className="subdued" style={{ fontSize: 13 }}>{t('更新 {date}', { date: fullDate(record.updatedAt) })}</span>
          </div>
        </div>
        <div className="actions">
          {canEdit && manualAutomations.length > 0 && (
            <Popover align="right" trigger={(toggle) => <button className="btn" onClick={toggle}><Play /> {t('実行')}</button>}>
              {(close) => (
                <>
                  <h4>{t('自動化を実行')}</h4>
                  {manualAutomations.map((automation) => (
                    <div key={automation.id} className="check-row" onClick={() => { close(); void runAutomation(automation); }}><Workflow size={14} /> {automation.name}</div>
                  ))}
                </>
              )}
            </Popover>
          )}
          {canEdit && <button className="btn btn-ghost icon-btn btn-danger" onClick={() => void remove()} title={t('ゴミ箱に移す')}><Trash2 /></button>}
        </div>
      </div>

      {object.key === 'project' && <ProjectSummary project={record} />}

      <div className="tabs">
        {tabs.map((item) => (
          <button key={item.key} data-tab={item.key} className={`tab ${tab === item.key ? 'active' : ''}`} onClick={() => setTab(item.key)}>
            {item.label} {item.count ? <span className="count">{item.count}</span> : null}
          </button>
        ))}
      </div>

      <div className={`detail-grid ${object.key === 'project' && tab === 'tasks' ? 'wide' : ''}`}>
        <div>
          {tab === 'overview' && longFields.map((field) => <LongField key={`${record.id}-${field.key}`} field={field} value={record.data[field.key]} editable={canEdit} onSave={(value) => save({ [field.key]: value })} />)}
          {tab === 'overview' && !longFields.length && <div className="subdued children-empty">{t('本文の欄はありません。右の「詳細」で書き足せます')}</div>}
          {otherBacklinks.filter((group) => tab === `children:${group.object.key}`).map((group) => (
                <div key={group.object.key} data-children={group.object.key}>
                  <div className="section-head" style={{ marginTop: 0 }}>
                    <h2>{group.object.labelPlural}</h2><span className="subdued">{group.records.length}</span>
                    {canEdit && linksTo(group.object) && <div className="actions"><button className="btn" onClick={() => startChild(group.object)}><Plus /> {t('{object}を足す', { object: group.object.labelSingular })}</button></div>}
                  </div>
                  {group.records.length
                    ? <RelatedTable object={group.object} records={group.records} relations={relations} />
                    : <div className="subdued children-empty">{t('つながった{object}はまだありません', { object: group.object.labelPlural })}</div>}
                </div>
          ))}

          {tab === 'activity' && (
            <>
              {canEdit && (
                <div className="composer" style={{ marginBottom: 24 }}>
                  <textarea className="textarea" placeholder={t('コメントを書く（⌘Enter で送る）')} value={comment} onChange={(event) => setComment(event.target.value)}
                    onKeyDown={(event) => (event.metaKey || event.ctrlKey) && event.key === 'Enter' && void postComment()} />
                  <footer><button className="btn btn-primary" disabled={!comment.trim()} onClick={() => void postComment()}>{t('送る')}</button></footer>
                </div>
              )}
              <div className="timeline">
                {entries.map((entry) =>
                  entry.kind === 'event' ? (
                    <div key={entry.event.id} className="tl-item">
                      <span className="tl-icon">{entry.event.actorKind === 'automation' ? <Workflow /> : entry.event.actorKind === 'api' ? <Bot /> : entry.event.type === 'file.uploaded' ? <Paperclip /> : <Pencil />}</span>
                      <div>
                        <div className="tl-title">{t('{actor} が{action}', { actor: entry.event.actorKind === 'automation' ? t('自動化@@actor') : entry.event.actorKind === 'api' ? t('{name}（MCP）', { name: memberName(entry.event.actorUserId) }) : memberName(entry.event.actorUserId), action: describeEvent(entry.event, object) })}</div>
                        <div className="tl-time">{fullDate(entry.event.createdAt)}</div>
                      </div>
                    </div>
                  ) : (
                    <div key={entry.comment.id} className="tl-item">
                      <span className={`tl-icon ${entry.comment.authorKind === 'ai' ? 'brand' : ''}`}>{entry.comment.authorKind === 'ai' ? <Sparkles /> : entry.comment.authorKind === 'automation' ? <Workflow /> : <MessageSquare />}</span>
                      <div>
                        <div className="tl-title">
                          {entry.comment.authorKind === 'ai' ? t('AI（{name} の依頼）', { name: memberName(entry.comment.authorUserId) }) : entry.comment.authorKind === 'automation' ? t('自動化@@actor') : memberName(entry.comment.authorUserId)}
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
                <h2>{t('作業')}</h2>
                {canEdit && taskLinkField && <div className="actions"><button className="btn" onClick={() => taskObject && startChild(taskObject, { status: 'todo' })}><Plus /> {t('作業を足す')}</button></div>}
              </div>
              {tasks.length && taskObject ? (
                object.key === 'project' ? (
                  <LinearBoard
                    object={taskObject}
                    records={tasks}
                    relations={relations}
                    groupKey="status"
                    display={{ cardFields: ['id', 'priority', 'assignee', 'finding', 'dueDate'], showEmpty: true }}
                    onOpen={(task) => navigate(path(`/o/task/${task.id}`))}
                    onCreate={(initial) => startChild(taskObject, initial)}
                  />
                ) : (
                  <RelatedTable object={taskObject} records={tasks} relations={relations} />
                )
              ) : <Empty image="/reflex/tools/logic-analyzer.svg" title={t('つながった作業はありません')} />}
            </>
          )}


          {tab === 'files' && (
            <>
              <div className="section-head" style={{ marginTop: 0 }}><h2>{t('証拠のファイル')}</h2></div>
              {timeline.data?.files.map((file) => (
                <div key={file.id} className="file-row">
                  <FileText size={16} className="muted" />
                  <span style={{ color: 'var(--text-strong)', fontWeight: 500 }}>{file.name}</span>
                  <span className="subdued">{formatSize(file.size)}</span>
                  <span className="mono subdued" title={`SHA-256 ${file.sha256}`}>sha256:{file.sha256.slice(0, 16)}</span>
                  <span className="subdued" style={{ marginLeft: 'auto' }}>{fullDate(file.createdAt)}</span>
                  <a className="btn btn-ghost icon-btn" href={`/api/w/${workspaceId}/files/download/${file.id}`} title={t('ダウンロード')}><Download /></a>
                </div>
              ))}
              {canEdit && (
                <label className={`dropzone ${dropping ? 'over' : ''}`}
                  onDragOver={(event: DragEvent) => { event.preventDefault(); setDropping(true); }}
                  onDragLeave={() => setDropping(false)}
                  onDrop={(event: DragEvent) => { event.preventDefault(); setDropping(false); void upload(event.dataTransfer.files); }}>
                  {t('ダンプ・ログ・写真をここに落とす（SHA-256 を記録します）')}
                  <input type="file" multiple hidden onChange={(event) => void upload(event.target.files)} />
                </label>
              )}
            </>
          )}
        </div>

        <aside className="detail-side">
          <div className="section-head" style={{ marginTop: 0 }}><h2>{t('詳細')}</h2></div>
          <div className="kv">
            {propFields.map((field) => (
              <PropertyRow key={field.key} field={field} value={record.data[field.key]} relations={relations} editable={canEdit} onChange={(value) => save({ [field.key]: value })} />
            ))}
            <div className="k">ID</div><div className="v mono">{identifierOf(object, record)}</div>
            <div className="k">{t('作成')}</div><div className="v subdued">{fullDate(record.createdAt)}</div>
          </div>
        </aside>
      </div>
      {creating && <CreateRecordDialog objectKey={creating.objectKey} initial={creating.initial} onClose={() => setCreating(null)} />}
      {toast.node}
    </div>
  );
};
