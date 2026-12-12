import { AUTOMATION_TEMPLATES, type AutomationAction, type AutomationInput, type AutomationTemplate, type AutomationTrigger, type Condition, type EventType } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Hand, Plus, Radio, Settings2, Trash2, Webhook, Zap } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../context';
import { Dialog, Empty, fullDate } from '../ui';

type Run = { status: string; detail: string; createdAt: string; triggerKind?: string };
type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: Condition[];
  actions: AutomationAction[];
  lastRun: Run | null;
};
type RunRow = { id: string; status: string; detail: string; triggerKind: string; createdAt: string; recordId: string | null };
type TriggerType = AutomationTrigger['type'];

const TRIGGERS: { type: TriggerType; label: string; help: string; icon: typeof Zap }[] = [
  { type: 'event', label: '出来事', help: '記録が作られた・変わったときなど', icon: Zap },
  { type: 'manual', label: '手で実行', help: '記録の画面の「実行」から', icon: Hand },
  { type: 'schedule', label: '定期', help: '決まった間隔で', icon: Clock },
  { type: 'webhook', label: '外からの Webhook', help: '外のツールから POST されたとき', icon: Webhook },
];

const EVENT_LABELS: Record<string, string> = {
  'record.created': '作られたとき',
  'record.updated': '変わったとき',
  'record.deleted': '消されたとき',
  'comment.created': 'コメントが付いたとき',
  'file.uploaded': 'ファイルが付いたとき',
};
const OP_LABELS: Record<Condition['op'], string> = {
  eq: 'が次と同じ',
  neq: 'が次と違う',
  in: 'が次のどれか',
  isEmpty: 'が空',
  isNotEmpty: 'が空でない',
  changedTo: 'が次に変わった',
};
const ACTION_LABELS: Record<AutomationAction['type'], string> = {
  setField: '項目を変える',
  createRecord: '記録を作る',
  deleteRecord: '記録を消す',
  comment: 'コメントを付ける',
  webhook: 'Webhook を送る',
};
// 記録が無いきっかけ（定期・外からの Webhook）では使えないこと
const RECORD_ACTIONS = new Set<AutomationAction['type']>(['setField', 'deleteRecord', 'comment']);
const INTERVALS = [
  { minutes: 15, label: '15 分ごと' },
  { minutes: 60, label: '1 時間ごと' },
  { minutes: 360, label: '6 時間ごと' },
  { minutes: 1440, label: '毎日' },
  { minutes: 10080, label: '毎週' },
];
const STATUS_TONE: Record<string, string> = { succeeded: 'success', failed: 'danger', skipped: 'neutral' };
const STATUS_LABEL: Record<string, string> = { succeeded: '成功', failed: '失敗', skipped: '飛ばした' };

const describeTrigger = (trigger: AutomationTrigger, objectLabel: (key: string) => string): string => {
  switch (trigger.type) {
    case 'event':
      return `${objectLabel(trigger.objectKey)}が${EVENT_LABELS[trigger.event]}`;
    case 'manual':
      return `${objectLabel(trigger.objectKey)}の画面から手で実行`;
    case 'schedule':
      return INTERVALS.find((interval) => interval.minutes === trigger.everyMinutes)?.label ?? `${trigger.everyMinutes} 分ごと`;
    case 'webhook':
      return '外から Webhook が届いたとき';
  }
};

const describeAction = (action: AutomationAction): string => {
  switch (action.type) {
    case 'setField':
      return `${action.field} を ${JSON.stringify(action.value)} に`;
    case 'createRecord':
      return `${action.objectKey} を作る`;
    case 'deleteRecord':
      return '記録を消す';
    case 'comment':
      return `「${action.body.slice(0, 30)}」`;
    case 'webhook':
      return action.url;
  }
};

const defaultAction = (type: AutomationAction['type'], triggerType: TriggerType): AutomationAction => {
  switch (type) {
    case 'setField':
      return { type, field: '', value: '' };
    case 'createRecord':
      return triggerType === 'webhook'
        ? { type, objectKey: 'finding', data: { title: '{{payload.title}}', severity: 'medium', status: 'triage' } }
        : { type, objectKey: 'task', data: { title: '{{record.identifier}} の確認', status: 'todo' }, linkField: 'finding' };
    case 'deleteRecord':
      return { type };
    case 'comment':
      return { type, body: '' };
    case 'webhook':
      return { type, url: 'https://' };
  }
};

const TEMPLATE_HELP: Record<TriggerType, string> = {
  event: '{{record.identifier}}・{{record.<項目>}}・{{record}}（全体）・{{url}} が使えます',
  manual: '{{record.identifier}}・{{record.<項目>}}・{{record}}（全体）・{{url}} が使えます',
  schedule: '定期の自動化は、記録を作るか Webhook を送るだけです',
  webhook: '届いた JSON を {{payload.<キー>}} で使えます（例: {{payload.title}}・{{payload.device.model}}）',
};

const AutomationEditor = ({ onClose, initial }: { onClose: () => void; initial?: AutomationInput }) => {
  const { workspaceId, objects } = useWorkspace();
  const queryClient = useQueryClient();
  const start = initial?.trigger;
  const [name, setName] = useState(initial?.name ?? '');
  const [triggerType, setTriggerType] = useState<TriggerType>(start?.type ?? 'event');
  const [event, setEvent] = useState<EventType>(start?.type === 'event' ? start.event : 'record.created');
  const [objectKey, setObjectKey] = useState(start?.type === 'event' || start?.type === 'manual' ? start.objectKey : 'finding');
  const [everyMinutes, setEveryMinutes] = useState(start?.type === 'schedule' ? start.everyMinutes : 1440);
  const [conditions, setConditions] = useState<Condition[]>(initial?.conditions ?? []);
  const [actions, setActions] = useState<AutomationAction[]>(initial?.actions ?? [defaultAction('comment', 'event')]);
  const [dataText, setDataText] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ webhookSecret: string | null; inboundUrl: string | null } | null>(null);
  const object = objects.find((candidate) => candidate.key === objectKey);
  const hasRecord = triggerType === 'event' || triggerType === 'manual';
  const actionTypes = (Object.keys(ACTION_LABELS) as AutomationAction['type'][]).filter((type) => hasRecord || !RECORD_ACTIONS.has(type));

  const chooseTrigger = (type: TriggerType) => {
    setTriggerType(type);
    if (type === 'schedule' || type === 'webhook') {
      setConditions([]);
      setActions([defaultAction('createRecord', type)]);
      setDataText({});
    }
  };

  const trigger = (): AutomationTrigger => {
    switch (triggerType) {
      case 'event':
        return { type: 'event', event, objectKey };
      case 'manual':
        return { type: 'manual', objectKey };
      case 'schedule':
        return { type: 'schedule', everyMinutes };
      case 'webhook':
        return { type: 'webhook' };
    }
  };

  const save = async () => {
    try {
      const prepared = actions.map((action, index) => {
        if (action.type === 'createRecord' && dataText[index] !== undefined) return { ...action, data: JSON.parse(dataText[index]!) };
        return action;
      });
      const result = await api<{ webhookSecret: string; inboundUrl: string | null }>(`/w/${workspaceId}/automations`, {
        body: { name, enabled: true, trigger: trigger(), conditions, actions: prepared },
      });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
      const sends = prepared.some((action) => action.type === 'webhook');
      if (sends || result.inboundUrl) setCreated({ webhookSecret: sends ? result.webhookSecret : null, inboundUrl: result.inboundUrl });
      else onClose();
    } catch (caught) {
      setError(caught instanceof SyntaxError ? '作る記録の中身が JSON になっていません' : caught instanceof ApiError ? caught.message : '保存できませんでした');
    }
  };

  if (created) {
    return (
      <Dialog title="控えておくもの" onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>控えました</button>}>
        <p className="muted">この画面を閉じると二度と見られません。</p>
        {created.inboundUrl && (
          <>
            <label className="label">受け取りの URL（ここに JSON を POST）</label>
            <div className="secret">{created.inboundUrl}</div>
            <div className="code-block" style={{ marginTop: 8 }}>{`curl -X POST '${created.inboundUrl}' \\\n  -H 'content-type: application/json' \\\n  -d '{"title": "UART が開いている"}'`}</div>
          </>
        )}
        {created.webhookSecret && (
          <>
            <label className="label">送る Webhook の署名の鍵</label>
            <div className="secret">{created.webhookSecret}</div>
            <p className="help">受け取る側で <code>x-bench-signature</code>（HMAC-SHA256、「タイムスタンプ.本文」に対して）を確かめるのに使います。</p>
          </>
        )}
      </Dialog>
    );
  }

  const updateAction = (index: number, next: AutomationAction) => setActions(actions.map((action, position) => (position === index ? next : action)));

  return (
    <Dialog
      title="自動化を作る"
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>やめる</button>
          <button className="btn btn-primary" disabled={!name.trim() || actions.length === 0} onClick={() => void save()}>作る</button>
        </>
      }
    >
      <label className="label">名前</label>
      <input className="input" value={name} onChange={(event_) => setName(event_.target.value)} placeholder="例: Critical の所見で作業を作る" />

      <label className="label">きっかけ</label>
      <div className="kind-grid">
        {TRIGGERS.map((item) => (
          <button key={item.type} type="button" className={`kind-option ${triggerType === item.type ? 'selected' : ''}`} onClick={() => chooseTrigger(item.type)} style={{ padding: 12 }}>
            <item.icon size={20} />
            <strong>{item.label}</strong>
            <span style={{ fontSize: 11 }}>{item.help}</span>
          </button>
        ))}
      </div>

      {hasRecord && (
        <div className="row" style={{ marginTop: 10 }}>
          <select className="select" value={objectKey} onChange={(event_) => setObjectKey(event_.target.value)}>
            {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.labelSingular}{triggerType === 'event' ? 'が' : 'で'}</option>)}
          </select>
          {triggerType === 'event' && (
            <select className="select" value={event} onChange={(event_) => setEvent(event_.target.value as EventType)}>
              {Object.entries(EVENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          )}
        </div>
      )}
      {triggerType === 'schedule' && (
        <select className="select" style={{ marginTop: 10 }} value={everyMinutes} onChange={(event_) => setEveryMinutes(Number(event_.target.value))}>
          {INTERVALS.map((interval) => <option key={interval.minutes} value={interval.minutes}>{interval.label}</option>)}
        </select>
      )}
      {triggerType === 'webhook' && <p className="help">作ると、受け取りの URL が一度だけ表示されます。URL を知っている人なら誰でも送れるので、秘密にしてください。</p>}

      {hasRecord && (
        <>
          <label className="label">条件（すべて満たすとき）</label>
          <div className="stack">
            {conditions.map((condition, index) => {
              const field = object?.fields.find((candidate) => candidate.key === condition.field);
              const replace = (next: Condition) => setConditions(conditions.map((item, position) => (position === index ? next : item)));
              return (
                <div key={index} className="row">
                  <select className="select" value={condition.field} onChange={(event_) => replace({ ...condition, field: event_.target.value })}>
                    <option value="">項目</option>
                    {object?.fields.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label}</option>)}
                  </select>
                  <select className="select" value={condition.op} onChange={(event_) => replace({ ...condition, op: event_.target.value as Condition['op'] })}>
                    {Object.entries(OP_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  {!['isEmpty', 'isNotEmpty'].includes(condition.op) &&
                    (field?.config.options ? (
                      <select className="select" value={String(condition.value ?? '')} onChange={(event_) => replace({ ...condition, value: event_.target.value })}>
                        <option value="">値</option>
                        {field.config.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    ) : (
                      <input className="input" value={String(condition.value ?? '')} onChange={(event_) => replace({ ...condition, value: event_.target.value })} />
                    ))}
                  <button className="btn btn-ghost icon-btn" onClick={() => setConditions(conditions.filter((_, position) => position !== index))}><Trash2 /></button>
                </div>
              );
            })}
            <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setConditions([...conditions, { field: '', op: 'eq', value: '' }])}><Plus /> 条件を足す</button>
          </div>
        </>
      )}

      <label className="label">すること（上から順に）</label>
      <p className="help" style={{ marginTop: -2, marginBottom: 8 }}>{TEMPLATE_HELP[triggerType]}</p>
      <div className="stack">
        {actions.map((action, index) => (
          <div key={index} className="card"><div className="card-body stack">
            <div className="row">
              <select className="select" value={action.type} onChange={(event_) => updateAction(index, defaultAction(event_.target.value as AutomationAction['type'], triggerType))}>
                {actionTypes.map((type) => <option key={type} value={type}>{ACTION_LABELS[type]}</option>)}
              </select>
              <button className="btn btn-ghost icon-btn" onClick={() => setActions(actions.filter((_, position) => position !== index))}><Trash2 /></button>
            </div>
            {action.type === 'setField' && (
              <div className="row">
                <select className="select" value={action.field} onChange={(event_) => updateAction(index, { ...action, field: event_.target.value })}>
                  <option value="">項目</option>
                  {object?.fields.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label}</option>)}
                </select>
                {(() => {
                  const field = object?.fields.find((candidate) => candidate.key === action.field);
                  return field?.config.options ? (
                    <select className="select" value={String(action.value ?? '')} onChange={(event_) => updateAction(index, { ...action, value: event_.target.value })}>
                      {field.config.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  ) : (
                    <input className="input" value={String(action.value ?? '')} onChange={(event_) => updateAction(index, { ...action, value: event_.target.value })} />
                  );
                })()}
              </div>
            )}
            {action.type === 'createRecord' && (
              <>
                <div className="row">
                  <select className="select" value={action.objectKey} onChange={(event_) => updateAction(index, { ...action, objectKey: event_.target.value })}>
                    {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.labelSingular}</option>)}
                  </select>
                  {hasRecord && <input className="input" placeholder="元の記録をつなぐ項目（例: finding）" value={action.linkField ?? ''} onChange={(event_) => updateAction(index, { ...action, linkField: event_.target.value || undefined })} />}
                </div>
                <textarea className="textarea mono" style={{ minHeight: 90 }} value={dataText[index] ?? JSON.stringify(action.data, null, 2)} onChange={(event_) => setDataText({ ...dataText, [index]: event_.target.value })} />
              </>
            )}
            {action.type === 'deleteRecord' && <p className="help">きっかけになった記録を消します（元に戻せません）。</p>}
            {action.type === 'comment' && (
              <textarea className="textarea" style={{ minHeight: 60 }} value={action.body} onChange={(event_) => updateAction(index, { ...action, body: event_.target.value })} placeholder="{{record.identifier}} などが使えます" />
            )}
            {action.type === 'webhook' && <input className="input" value={action.url} onChange={(event_) => updateAction(index, { ...action, url: event_.target.value })} />}
          </div></div>
        ))}
        <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setActions([...actions, defaultAction(hasRecord ? 'comment' : 'webhook', triggerType)])}><Plus /> することを足す</button>
      </div>
      {error && <div className="error">{error}</div>}
    </Dialog>
  );
};

const RunsDialog = ({ automation, onClose }: { automation: Automation; onClose: () => void }) => {
  const { workspaceId } = useWorkspace();
  const runs = useQuery({ queryKey: [workspaceId, 'runs', automation.id], queryFn: () => api<RunRow[]>(`/w/${workspaceId}/automations/${automation.id}/runs`) });
  return (
    <Dialog title={`${automation.name} の実行の記録`} wide onClose={onClose} footer={<button className="btn" onClick={onClose}>閉じる</button>}>
      {runs.data?.length === 0 && <p className="muted">まだ動いていません。</p>}
      <table className="table">
        <tbody>
          {runs.data?.map((run) => (
            <tr key={run.id}>
              <td><span className={`badge ${STATUS_TONE[run.status] ?? 'neutral'}`}>{STATUS_LABEL[run.status] ?? run.status}</span></td>
              <td className="subdued">{TRIGGERS.find((item) => item.type === run.triggerKind)?.label ?? run.triggerKind}</td>
              <td style={{ whiteSpace: 'normal' }}>{run.detail}</td>
              <td className="subdued" style={{ textAlign: 'right' }}>{fullDate(run.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
};

// ひな形の一覧。そのまま使えるものは 1 回押すだけで作り、設定が要るものは編集画面を開く
const TemplateGallery = ({ existing, onCustomize }: { existing: string[]; onCustomize: (template: AutomationTemplate) => void }) => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const use = useMutation({
    mutationFn: (template: AutomationTemplate) => api(`/w/${workspaceId}/automations`, { body: template.input }),
    onSuccess: (_result, template) => {
      setMessage(`「${template.title}」を作りました。`);
      void queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
    },
    onError: (error) => setMessage(error instanceof ApiError ? error.message : '作れませんでした'),
  });
  const available = AUTOMATION_TEMPLATES.filter((template) => template.objectKeys.every((key) => objects.some((object) => object.key === key)));
  if (!isAdmin || available.length === 0) return null;
  return (
    <section className="tpl">
      <div className="tpl-head">
        <h2>ひな形から作る</h2>
        {message && <span className="muted" style={{ fontSize: 13 }}>{message}</span>}
      </div>
      <div className="tpl-grid">
        {available.map((template) => {
          const added = existing.includes(template.input.name);
          return (
            <div key={template.key} className="tpl-card">
              <img src={template.image} alt="" />
              <div className="tpl-text">
                <h3>{template.title}</h3>
                <p>{template.description}</p>
              </div>
              <div className="tpl-foot">
                {added ? (
                  <span className="tpl-added"><Check size={14} /> 追加済み</span>
                ) : template.setup ? (
                  <button className="btn" title={template.setup} onClick={() => onCustomize(template)}><Settings2 /> 設定して使う</button>
                ) : (
                  <button className="btn btn-primary" disabled={use.isPending} onClick={() => use.mutate(template)}><Plus /> 使う</button>
                )}
                {!added && !template.setup && <button className="btn btn-ghost" onClick={() => onCustomize(template)}>変えて使う</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export const AutomationsPage = () => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<boolean | AutomationInput>(false);
  const [viewingRuns, setViewingRuns] = useState<Automation | null>(null);
  const automations = useQuery({ queryKey: [workspaceId, 'automations'], queryFn: () => api<Automation[]>(`/w/${workspaceId}/automations`) });
  const toggle = useMutation({
    mutationFn: (automation: Automation) =>
      api(`/w/${workspaceId}/automations/${automation.id}`, {
        method: 'PUT',
        body: { name: automation.name, enabled: !automation.enabled, trigger: automation.trigger, conditions: automation.conditions, actions: automation.actions },
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/w/${workspaceId}/automations/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] }),
  });
  const objectLabel = (key: string) => objects.find((object) => object.key === key)?.labelSingular ?? key;

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">自動化</h1>
        <div className="actions">{isAdmin && <button className="btn btn-primary" onClick={() => setEditing(true)}><Plus /> 自動化を作る</button>}</div>
      </div>
      <div className="banner">
        <img src="/reflex/scenes/hero-iot-to-cloud.svg" alt="" />
        <div>
          <h2>きっかけ → 条件 → すること</h2>
          <p className="muted">記録の出来事・手での実行・定期・外からの Webhook をきっかけに、項目の変更・記録の作成・コメント・Webhook を順に行います。自動化は作った人の権限で動きます。</p>
        </div>
      </div>
      {automations.data?.length === 0 ? (
        isAdmin ? null : <Empty image="/reflex/tools/jumper-wires.svg" title="自動化はまだありません" />
      ) : (
        <table className="table">
          <thead>
            <tr><th>名前</th><th>きっかけ</th><th>すること</th><th>最後の実行</th><th style={{ width: 120 }} /></tr>
          </thead>
          <tbody>
            {automations.data?.map((automation) => {
              const Icon = TRIGGERS.find((item) => item.type === automation.trigger.type)?.icon ?? Radio;
              return (
                <tr key={automation.id} className="clickable" onClick={() => setViewingRuns(automation)}>
                  <td className="primary">
                    <span className="row">{automation.name} {!automation.enabled && <span className="badge neutral">止めている</span>}</span>
                  </td>
                  <td><span className="row"><Icon size={14} color="var(--brand)" /> {describeTrigger(automation.trigger, objectLabel)}</span></td>
                  <td style={{ whiteSpace: 'normal' }}>
                    {automation.actions.map((action, index) => <div key={index} className="muted" style={{ fontSize: 13 }}>{ACTION_LABELS[action.type]}: {describeAction(action)}</div>)}
                  </td>
                  <td>
                    {automation.lastRun ? (
                      <span className="row"><span className={`badge ${STATUS_TONE[automation.lastRun.status] ?? 'neutral'}`}>{STATUS_LABEL[automation.lastRun.status] ?? automation.lastRun.status}</span><span className="subdued">{fullDate(automation.lastRun.createdAt)}</span></span>
                    ) : <span className="subdued">—</span>}
                  </td>
                  <td onClick={(event) => event.stopPropagation()} style={{ textAlign: 'right' }}>
                    {isAdmin && (
                      <span className="row" style={{ justifyContent: 'flex-end' }}>
                        <label className="row muted" style={{ fontSize: 12 }}><input type="checkbox" checked={automation.enabled} onChange={() => toggle.mutate(automation)} /> 有効</label>
                        <button className="btn btn-ghost icon-btn" onClick={() => window.confirm('この自動化を消しますか？') && remove.mutate(automation.id)}><Trash2 /></button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <TemplateGallery existing={(automations.data ?? []).map((automation) => automation.name)} onCustomize={(template) => setEditing(template.input)} />
      {editing && <AutomationEditor initial={typeof editing === 'object' ? editing : undefined} onClose={() => setEditing(false)} />}
      {viewingRuns && <RunsDialog automation={viewingRuns} onClose={() => setViewingRuns(null)} />}
    </div>
  );
};
