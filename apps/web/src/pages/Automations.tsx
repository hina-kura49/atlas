import { AUTOMATION_TEMPLATES, type GalleryItem, type AutomationAction, type AutomationInput, type AutomationTemplate, type AutomationTrigger, type Condition, type EventType } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Clock, Flag, Globe2, Hand, Plus, Radio, Search, Settings2, Trash2, Users, Webhook, Zap } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../context';
import { getLang, t } from '../i18n';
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
  'record.restored': 'ゴミ箱から戻されたとき',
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
      return t('{object}が{event}', { object: objectLabel(trigger.objectKey), event: t(EVENT_LABELS[trigger.event] ?? trigger.event) });
    case 'manual':
      return t('{object}の画面から手で実行', { object: objectLabel(trigger.objectKey) });
    case 'schedule':
      return t(INTERVALS.find((interval) => interval.minutes === trigger.everyMinutes)?.label ?? '{count} 分ごと', { count: trigger.everyMinutes });
    case 'webhook':
      return t('外から Webhook が届いたとき');
  }
};

const describeAction = (action: AutomationAction): string => {
  switch (action.type) {
    case 'setField':
      return t('{field} を {value} に', { field: action.field, value: JSON.stringify(action.value) });
    case 'createRecord':
      return t('{object} を作る', { object: action.objectKey });
    case 'deleteRecord':
      return t('記録を消す');
    case 'comment':
      return t('「{text}」', { text: action.body.slice(0, 30) });
    case 'webhook':
      return action.url || t('（送り先は自分で入れる）');
  }
};

const defaultAction = (type: AutomationAction['type'], triggerType: TriggerType): AutomationAction => {
  switch (type) {
    case 'setField':
      return { type, field: '', value: '' };
    case 'createRecord':
      return triggerType === 'webhook'
        ? { type, objectKey: 'finding', data: { title: '{{payload.title}}', severity: 'medium', status: 'triage' } }
        : { type, objectKey: 'task', data: { title: t('{{record.identifier}} の確認'), status: 'todo' }, linkField: 'finding' };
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

// ひな形の中身（名前・作る作業の題・コメント）は日本語で持っているので、使うときにいまの言語にする
const localizeInput = (input: AutomationInput): AutomationInput => ({
  ...input,
  name: t(input.name),
  actions: input.actions.map((action) => {
    if (action.type === 'comment') return { ...action, body: t(action.body) };
    if (action.type === 'createRecord' && typeof action.data.title === 'string') return { ...action, data: { ...action.data, title: t(action.data.title) } };
    return action;
  }),
});

// galleryId があるときは、公開の一覧の自動化を、中身を確かめて（送り先などを入れて）から入れる
const AutomationEditor = ({ onClose, initial, galleryId }: { onClose: () => void; initial?: AutomationInput; galleryId?: string }) => {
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
      const input = { name, enabled: !galleryId, trigger: trigger(), conditions, actions: prepared };
      const result = galleryId
        ? await api<{ webhookSecret: string; inboundUrl: string | null }>(`/w/${workspaceId}/gallery/${galleryId}/install`, { body: { input } })
        : await api<{ webhookSecret: string; inboundUrl: string | null }>(`/w/${workspaceId}/automations`, { body: input });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
      if (galleryId) await queryClient.invalidateQueries({ queryKey: ['gallery'] });
      const sends = prepared.some((action) => action.type === 'webhook');
      if (sends || result.inboundUrl) setCreated({ webhookSecret: sends ? result.webhookSecret : null, inboundUrl: result.inboundUrl });
      else onClose();
    } catch (caught) {
      setError(caught instanceof SyntaxError ? t('作る記録の中身が JSON になっていません') : caught instanceof ApiError ? caught.message : t('保存できませんでした'));
    }
  };

  if (created) {
    const signatureHelp = t('受け取る側で {header}（HMAC-SHA256、「タイムスタンプ.本文」に対して）を確かめるのに使います。').split('{header}');
    return (
      <Dialog title={t('控えておくもの')} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>{t('控えました')}</button>}>
        <p className="muted">{t('この画面を閉じると二度と見られません。')}</p>
        {created.inboundUrl && (
          <>
            <label className="label">{t('受け取りの URL（ここに JSON を POST）')}</label>
            <div className="secret">{created.inboundUrl}</div>
            <div className="code-block" style={{ marginTop: 8 }}>{`curl -X POST '${created.inboundUrl}' \\\n  -H 'content-type: application/json' \\\n  -d '{"title": "${t('UART が開いている')}"}'`}</div>
          </>
        )}
        {created.webhookSecret && (
          <>
            <label className="label">{t('送る Webhook の署名の鍵')}</label>
            <div className="secret">{created.webhookSecret}</div>
            <p className="help">{signatureHelp[0]}<code>x-bench-signature</code>{signatureHelp[1]}</p>
          </>
        )}
      </Dialog>
    );
  }

  const updateAction = (index: number, next: AutomationAction) => setActions(actions.map((action, position) => (position === index ? next : action)));

  return (
    <Dialog
      title={galleryId ? t('公開された自動化を使う') : t('自動化を作る')}
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('やめる')}</button>
          <button className="btn btn-primary" disabled={!name.trim() || actions.length === 0} onClick={() => void save()}>{galleryId ? t('止めた状態で入れる') : t('作る')}</button>
        </>
      }
    >
      {galleryId && <p className="help" style={{ marginTop: 0 }}>{t('ほかの人が作った自動化です。止めた状態で入れるので、中身を確かめてから有効にしてください。')}</p>}
      <label className="label">{t('名前')}</label>
      <input className="input" value={name} onChange={(event_) => setName(event_.target.value)} placeholder={t('例: Critical の所見で作業を作る')} />

      <label className="label">{t('きっかけ')}</label>
      <div className="kind-grid">
        {TRIGGERS.map((item) => (
          <button key={item.type} type="button" className={`kind-option ${triggerType === item.type ? 'selected' : ''}`} onClick={() => chooseTrigger(item.type)} style={{ padding: 12 }}>
            <item.icon size={20} />
            <strong>{t(item.label)}</strong>
            <span style={{ fontSize: 11 }}>{t(item.help)}</span>
          </button>
        ))}
      </div>

      {hasRecord && (
        <div className="row" style={{ marginTop: 10 }}>
          <select className="select" value={objectKey} onChange={(event_) => setObjectKey(event_.target.value)}>
            {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{t(triggerType === 'event' ? '{object}が' : '{object}で', { object: candidate.labelSingular })}</option>)}
          </select>
          {triggerType === 'event' && (
            <select className="select" value={event} onChange={(event_) => setEvent(event_.target.value as EventType)}>
              {Object.entries(EVENT_LABELS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          )}
        </div>
      )}
      {triggerType === 'schedule' && (
        <select className="select" style={{ marginTop: 10 }} value={everyMinutes} onChange={(event_) => setEveryMinutes(Number(event_.target.value))}>
          {INTERVALS.map((interval) => <option key={interval.minutes} value={interval.minutes}>{t(interval.label)}</option>)}
        </select>
      )}
      {triggerType === 'webhook' && <p className="help">{t('作ると、受け取りの URL が一度だけ表示されます。URL を知っている人なら誰でも送れるので、秘密にしてください。')}</p>}

      {hasRecord && (
        <>
          <label className="label">{t('条件（すべて満たすとき）')}</label>
          <div className="stack">
            {conditions.map((condition, index) => {
              const field = object?.fields.find((candidate) => candidate.key === condition.field);
              const replace = (next: Condition) => setConditions(conditions.map((item, position) => (position === index ? next : item)));
              return (
                <div key={index} className="row">
                  <select className="select" value={condition.field} onChange={(event_) => replace({ ...condition, field: event_.target.value })}>
                    <option value="">{t('項目')}</option>
                    {object?.fields.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.label}</option>)}
                  </select>
                  <select className="select" value={condition.op} onChange={(event_) => replace({ ...condition, op: event_.target.value as Condition['op'] })}>
                    {Object.entries(OP_LABELS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                  {!['isEmpty', 'isNotEmpty'].includes(condition.op) &&
                    (field?.config.options ? (
                      <select className="select" value={String(condition.value ?? '')} onChange={(event_) => replace({ ...condition, value: event_.target.value })}>
                        <option value="">{t('値')}</option>
                        {field.config.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    ) : (
                      <input className="input" value={String(condition.value ?? '')} onChange={(event_) => replace({ ...condition, value: event_.target.value })} />
                    ))}
                  <button className="btn btn-ghost icon-btn" onClick={() => setConditions(conditions.filter((_, position) => position !== index))}><Trash2 /></button>
                </div>
              );
            })}
            <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setConditions([...conditions, { field: '', op: 'eq', value: '' }])}><Plus /> {t('条件を足す')}</button>
          </div>
        </>
      )}

      <label className="label">{t('すること（上から順に）')}</label>
      <p className="help" style={{ marginTop: -2, marginBottom: 8 }}>{t(TEMPLATE_HELP[triggerType])}</p>
      <div className="stack">
        {actions.map((action, index) => (
          <div key={index} className="card"><div className="card-body stack">
            <div className="row">
              <select className="select" value={action.type} onChange={(event_) => updateAction(index, defaultAction(event_.target.value as AutomationAction['type'], triggerType))}>
                {actionTypes.map((type) => <option key={type} value={type}>{t(ACTION_LABELS[type])}</option>)}
              </select>
              <button className="btn btn-ghost icon-btn" onClick={() => setActions(actions.filter((_, position) => position !== index))}><Trash2 /></button>
            </div>
            {action.type === 'setField' && (
              <div className="row">
                <select className="select" value={action.field} onChange={(event_) => updateAction(index, { ...action, field: event_.target.value })}>
                  <option value="">{t('項目')}</option>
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
                  {hasRecord && <input className="input" placeholder={t('元の記録をつなぐ項目（例: finding）')} value={action.linkField ?? ''} onChange={(event_) => updateAction(index, { ...action, linkField: event_.target.value || undefined })} />}
                </div>
                <textarea className="textarea mono" style={{ minHeight: 90 }} value={dataText[index] ?? JSON.stringify(action.data, null, 2)} onChange={(event_) => setDataText({ ...dataText, [index]: event_.target.value })} />
              </>
            )}
            {action.type === 'deleteRecord' && <p className="help">{t('きっかけになった記録を消します（元に戻せません）。')}</p>}
            {action.type === 'comment' && (
              <textarea className="textarea" style={{ minHeight: 60 }} value={action.body} onChange={(event_) => updateAction(index, { ...action, body: event_.target.value })} placeholder={t('{{record.identifier}} などが使えます')} />
            )}
            {action.type === 'webhook' && <input className="input" placeholder="https://" value={action.url} onChange={(event_) => updateAction(index, { ...action, url: event_.target.value })} />}
          </div></div>
        ))}
        <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setActions([...actions, defaultAction(hasRecord ? 'comment' : 'webhook', triggerType)])}><Plus /> {t('することを足す')}</button>
      </div>
      {error && <div className="error">{error}</div>}
    </Dialog>
  );
};

const RunsDialog = ({ automation, onClose }: { automation: Automation; onClose: () => void }) => {
  const { workspaceId } = useWorkspace();
  const runs = useQuery({ queryKey: [workspaceId, 'runs', automation.id], queryFn: () => api<RunRow[]>(`/w/${workspaceId}/automations/${automation.id}/runs`) });
  return (
    <Dialog title={t('{name} の実行の記録', { name: automation.name })} wide onClose={onClose} footer={<button className="btn" onClick={onClose}>{t('閉じる')}</button>}>
      {runs.data?.length === 0 && <p className="muted">{t('まだ動いていません。')}</p>}
      <table className="table">
        <tbody>
          {runs.data?.map((run) => (
            <tr key={run.id}>
              <td><span className={`badge ${STATUS_TONE[run.status] ?? 'neutral'}`}>{t(STATUS_LABEL[run.status] ?? run.status)}</span></td>
              <td className="subdued">{t(TRIGGERS.find((item) => item.type === run.triggerKind)?.label ?? run.triggerKind)}</td>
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
    mutationFn: (template: AutomationTemplate) => api(`/w/${workspaceId}/automations`, { body: localizeInput(template.input) }),
    onSuccess: (_result, template) => {
      setMessage(t('「{title}」を作りました。', { title: t(template.title) }));
      void queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
    },
    onError: (error) => setMessage(error instanceof ApiError ? error.message : t('作れませんでした')),
  });
  const available = AUTOMATION_TEMPLATES.filter((template) => template.objectKeys.every((key) => objects.some((object) => object.key === key)));
  if (!isAdmin || available.length === 0) return null;
  return (
    <section className="tpl">
      <div className="tpl-head">
        <h2>{t('ひな形から作る')}</h2>
        {message && <span className="muted" style={{ fontSize: 13 }}>{message}</span>}
      </div>
      <div className="tpl-grid">
        {available.map((template) => {
          const added = existing.includes(template.input.name) || existing.includes(t(template.input.name));
          return (
            <div key={template.key} className="tpl-card">
              <img src={template.image} alt="" />
              <div className="tpl-text">
                <h3>{t(template.title)}</h3>
                <p>{t(template.description)}</p>
              </div>
              <div className="tpl-foot">
                {added ? (
                  <span className="tpl-added"><Check size={14} /> {t('追加済み')}</span>
                ) : template.setup ? (
                  <button className="btn" title={t(template.setup)} onClick={() => onCustomize(template)}><Settings2 /> {t('設定して使う')}</button>
                ) : (
                  <button className="btn btn-primary" disabled={use.isPending} onClick={() => use.mutate(template)}><Plus /> {t('使う')}</button>
                )}
                {!added && !template.setup && <button className="btn btn-ghost" onClick={() => onCustomize(template)}>{t('変えて使う')}</button>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};


// 自動化を公開の一覧に載せる。名前・題・説明・中身が世界中の人に見える
const PublishDialog = ({ automation, onClose }: { automation: Automation; onClose: () => void }) => {
  const { workspaceId, me } = useWorkspace();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(automation.name);
  const [description, setDescription] = useState('');
  const [done, setDone] = useState(false);
  const publish = useMutation({
    mutationFn: () => api(`/w/${workspaceId}/automations/${automation.id}/publish`, { body: { title, description } }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ['gallery'] });
    },
  });
  if (done) {
    return (
      <Dialog title={t('公開しました')} onClose={onClose} footer={<button className="btn btn-primary" onClick={onClose}>{t('閉じる')}</button>}>
        <p className="muted">{t('「みんなの自動化」に載りました。同じ自動化をもう一度公開すると、載せたものが新しい中身に変わります。')}</p>
      </Dialog>
    );
  }
  const sends = automation.actions.some((action) => action.type === 'webhook');
  return (
    <Dialog
      title={t('世界中の人と共有する')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('やめる')}</button>
          <button className="btn btn-primary" disabled={!title.trim() || publish.isPending} onClick={() => publish.mutate()}><Globe2 /> {t('公開する')}</button>
        </>
      }
    >
      <label className="label">{t('題')}</label>
      <input className="input" maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} />
      <label className="label">{t('説明')}</label>
      <textarea className="textarea" maxLength={500} style={{ minHeight: 80 }} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t('何が起きたら、何をするのか。どんなときに便利か。')} />
      <ul className="gal-notes">
        <li>{t('Reflex Atlas を使う世界中の人に、あなたの名前（{name}）・題・説明・自動化の中身が見えます。メールアドレスとワークスペースは出ません。', { name: me.user.name })}</li>
        {sends && <li>{t('Webhook の送り先の URL は抜いて公開します。使う人が自分の送り先を入れます。')}</li>}
        <li>{t('記録の中身（所見や作業）は載りません。中身の文に、依頼元の名前などの秘密を書いていないか確かめてください。')}</li>
      </ul>
      {publish.error && <div className="error">{publish.error instanceof ApiError ? publish.error.message : t('公開できませんでした')}</div>}
    </Dialog>
  );
};

const ReportDialog = ({ item, onClose }: { item: GalleryItem; onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const report = useMutation({
    mutationFn: () => api(`/gallery/${item.id}/report`, { body: { reason } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['gallery'] });
      onClose();
    },
  });
  return (
    <Dialog
      title={t('「{title}」を通報する', { title: item.title })}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{t('やめる')}</button>
          <button className="btn btn-danger" disabled={!reason.trim() || report.isPending} onClick={() => report.mutate()}>{t('通報する')}</button>
        </>
      }
    >
      <p className="muted">{t('迷惑なもの・危ないもの（知らない送り先へ記録を送るなど）を知らせてください。通報が重なると一覧から隠れます。')}</p>
      <textarea className="textarea" maxLength={500} style={{ minHeight: 80, marginTop: 10 }} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('理由')} />
      {report.error && <div className="error">{report.error instanceof ApiError ? report.error.message : t('送れませんでした')}</div>}
    </Dialog>
  );
};

// みんなの自動化（公開の一覧）。探して、そのまま入れるか、中身を確かめて入れる
const CommunityGallery = ({ existing, onCustomize }: { existing: string[]; onCustomize: (item: GalleryItem) => void }) => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [q, setQ] = useState('');
  const [lang, setLang] = useState<'all' | 'mine-lang'>('mine-lang');
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const [mine, setMine] = useState(false);
  const [reporting, setReporting] = useState<GalleryItem | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const params = new URLSearchParams({ sort, lang: lang === 'all' ? 'all' : getLang(), mine: mine ? '1' : '0', ...(q.trim() ? { q: q.trim() } : {}) });
  const gallery = useQuery({
    queryKey: ['gallery', params.toString()],
    queryFn: () => api<{ items: GalleryItem[]; hasMore: boolean; moderator: boolean }>(`/gallery?${params.toString()}`),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gallery'] });
    void queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
  };
  const fail = (error: unknown) => setMessage(error instanceof ApiError ? error.message : t('うまくいきませんでした'));
  const install = useMutation({
    mutationFn: (item: GalleryItem) => api(`/w/${workspaceId}/gallery/${item.id}/install`, { body: {} }),
    onSuccess: (_result, item) => {
      setMessage(t('「{title}」を止めた状態で入れました。中身を確かめてから有効にしてください。', { title: item.title }));
      refresh();
    },
    onError: fail,
  });
  const unpublish = useMutation({ mutationFn: (item: GalleryItem) => api(`/gallery/${item.id}`, { method: 'DELETE' }), onSuccess: refresh, onError: fail });
  const restore = useMutation({ mutationFn: (item: GalleryItem) => api(`/gallery/${item.id}`, { method: 'PATCH', body: { status: 'published' } }), onSuccess: refresh, onError: fail });
  const objectLabel = (key: string) => objects.find((object) => object.key === key)?.labelSingular ?? key;
  const items = gallery.data?.items ?? [];

  return (
    <section className="tpl gal">
      <div className="tpl-head">
        <h2>{t('みんなの自動化')}</h2>
        <span className="muted" style={{ fontSize: 13 }}>{t('世界中の Reflex Atlas の使い手が公開した自動化です。')}</span>
      </div>
      <div className="gal-bar">
        <label className="gal-search"><Search size={14} /><input value={q} onChange={(event) => setQ(event.target.value)} placeholder={t('題や説明で探す')} /></label>
        <select className="select" value={lang} onChange={(event) => setLang(event.target.value as 'all' | 'mine-lang')}>
          <option value="mine-lang">{t('いまの言語')}</option>
          <option value="all">{t('すべての言語')}</option>
        </select>
        <select className="select" value={sort} onChange={(event) => setSort(event.target.value as 'popular' | 'new')}>
          <option value="popular">{t('よく使われている順')}</option>
          <option value="new">{t('新しい順')}</option>
        </select>
        <label className="row muted" style={{ fontSize: 13 }}><input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} /> {t('自分が公開したもの')}</label>
      </div>
      {message && <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>{message}</p>}
      {gallery.isSuccess && items.length === 0 && (
        <p className="muted" style={{ fontSize: 13 }}>{mine ? t('まだ公開していません。上の一覧の地球のボタンから公開できます。') : t('見つかりませんでした。')}</p>
      )}
      <div className="tpl-grid">
        {items.map((item) => {
          const added = existing.includes(item.input.name) || existing.includes(item.title);
          return (
            <div key={item.id} className="tpl-card gal-card">
              <div className="tpl-text">
                <h3>{item.title} {item.status === 'hidden' && <span className="badge neutral">{t('隠れています')}</span>}</h3>
                {item.description && <p>{item.description}</p>}
                <div className="gal-flow">
                  <div><span>{t('きっかけ')}</span>{describeTrigger(item.input.trigger, objectLabel)}</div>
                  {item.input.actions.map((action, index) => <div key={index}><span>{t(ACTION_LABELS[action.type])}</span>{describeAction(action)}</div>)}
                </div>
              </div>
              <div className="gal-meta">
                <span><Users size={12} /> {item.authorName}</span>
                <span>{t('{count} のワークスペースが使用', { count: item.installCount })}</span>
                {item.lang !== getLang() && <span className="badge neutral">{item.lang === 'ja' ? '日本語' : 'English'}</span>}
              </div>
              <div className="tpl-foot">
                {isAdmin && item.status === 'published' && (added ? (
                  <span className="tpl-added"><Check size={14} /> {t('追加済み')}</span>
                ) : item.needsSetup ? (
                  <button className="btn" onClick={() => onCustomize(item)}><Settings2 /> {t('設定して使う')}</button>
                ) : (
                  <>
                    <button className="btn btn-primary" disabled={install.isPending} onClick={() => install.mutate(item)}><Plus /> {t('使う')}</button>
                    <button className="btn btn-ghost" onClick={() => onCustomize(item)}>{t('変えて使う')}</button>
                  </>
                ))}
                <span style={{ flex: 1 }} />
                {item.status === 'hidden' && gallery.data?.moderator && <button className="btn btn-ghost" onClick={() => restore.mutate(item)}>{t('戻す')}</button>}
                {(item.mine || gallery.data?.moderator) && (
                  <button className="btn btn-ghost" onClick={() => window.confirm(t('「{title}」の公開をやめますか？', { title: item.title })) && unpublish.mutate(item)}>{t('公開をやめる')}</button>
                )}
                {!item.mine && (item.reportedByMe ? (
                  <span className="subdued" style={{ fontSize: 12 }}>{t('通報済み')}</span>
                ) : (
                  <button className="btn btn-ghost icon-btn" title={t('通報する')} aria-label={t('通報する')} onClick={() => setReporting(item)}><Flag /></button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {!isAdmin && items.length > 0 && <p className="help">{t('使うには、ワークスペースの管理者以上の役割が要ります。')}</p>}
      {reporting && <ReportDialog item={reporting} onClose={() => setReporting(null)} />}
    </section>
  );
};

export const AutomationsPage = () => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<boolean | AutomationInput>(false);
  const [installing, setInstalling] = useState<GalleryItem | null>(null);
  const [publishing, setPublishing] = useState<Automation | null>(null);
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
        <h1 className="page-title">{t('自動化')}</h1>
        <div className="actions">{isAdmin && <button className="btn btn-primary" onClick={() => setEditing(true)}><Plus /> {t('自動化を作る')}</button>}</div>
      </div>
      <div className="banner">
        <img src="/reflex/scenes/hero-iot-to-cloud.svg" alt="" />
        <div>
          <h2>{t('きっかけ → 条件 → すること')}</h2>
          <p className="muted">{t('記録の出来事・手での実行・定期・外からの Webhook をきっかけに、項目の変更・記録の作成・コメント・Webhook を順に行います。自動化は作った人の権限で動きます。')}</p>
        </div>
      </div>
      {automations.data?.length === 0 ? (
        isAdmin ? null : <Empty image="/reflex/tools/jumper-wires.svg" title={t('自動化はまだありません')} />
      ) : (
        <table className="table">
          <thead>
            <tr><th>{t('名前')}</th><th>{t('きっかけ')}</th><th>{t('すること')}</th><th>{t('最後の実行')}</th><th style={{ width: 160 }} /></tr>
          </thead>
          <tbody>
            {automations.data?.map((automation) => {
              const Icon = TRIGGERS.find((item) => item.type === automation.trigger.type)?.icon ?? Radio;
              return (
                <tr key={automation.id} className="clickable" onClick={() => setViewingRuns(automation)}>
                  <td className="primary">
                    <span className="row">{automation.name} {!automation.enabled && <span className="badge neutral">{t('止めている')}</span>}</span>
                  </td>
                  <td><span className="row"><Icon size={14} color="var(--brand)" /> {describeTrigger(automation.trigger, objectLabel)}</span></td>
                  <td style={{ whiteSpace: 'normal' }}>
                    {automation.actions.map((action, index) => <div key={index} className="muted" style={{ fontSize: 13 }}>{t(ACTION_LABELS[action.type])}: {describeAction(action)}</div>)}
                  </td>
                  <td>
                    {automation.lastRun ? (
                      <span className="row"><span className={`badge ${STATUS_TONE[automation.lastRun.status] ?? 'neutral'}`}>{t(STATUS_LABEL[automation.lastRun.status] ?? automation.lastRun.status)}</span><span className="subdued">{fullDate(automation.lastRun.createdAt)}</span></span>
                    ) : <span className="subdued">—</span>}
                  </td>
                  <td onClick={(event) => event.stopPropagation()} style={{ textAlign: 'right' }}>
                    {isAdmin && (
                      <span className="row" style={{ justifyContent: 'flex-end' }}>
                        <label className="row muted" style={{ fontSize: 12 }}><input type="checkbox" checked={automation.enabled} onChange={() => toggle.mutate(automation)} /> {t('有効')}</label>
                        <button className="btn btn-ghost icon-btn" title={t('世界中の人と共有する')} aria-label={t('世界中の人と共有する')} onClick={() => setPublishing(automation)}><Globe2 /></button>
                        <button className="btn btn-ghost icon-btn" onClick={() => window.confirm(t('この自動化を消しますか？')) && remove.mutate(automation.id)}><Trash2 /></button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <TemplateGallery existing={(automations.data ?? []).map((automation) => automation.name)} onCustomize={(template) => setEditing(localizeInput(template.input))} />
      <CommunityGallery existing={(automations.data ?? []).map((automation) => automation.name)} onCustomize={setInstalling} />
      {installing && <AutomationEditor key={installing.id} galleryId={installing.id} initial={installing.input} onClose={() => setInstalling(null)} />}
      {publishing && <PublishDialog automation={publishing} onClose={() => setPublishing(null)} />}
      {editing && <AutomationEditor initial={typeof editing === 'object' ? editing : undefined} onClose={() => setEditing(false)} />}
      {viewingRuns && <RunsDialog automation={viewingRuns} onClose={() => setViewingRuns(null)} />}
    </div>
  );
};
