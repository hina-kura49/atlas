import type { AutomationAction, Condition, EventType } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Workflow } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../context';
import { Empty, fullDate, Modal } from '../ui';

type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { event: EventType; objectKey: string };
  conditions: Condition[];
  actions: AutomationAction[];
  lastRun: { status: string; detail: string; createdAt: string } | null;
};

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
  comment: 'コメントを付ける',
  webhook: 'Webhook を送る',
  aiJob: 'AI に頼む',
};

const describeAction = (action: AutomationAction): string => {
  switch (action.type) {
    case 'setField':
      return `${action.field} を ${JSON.stringify(action.value)} に`;
    case 'createRecord':
      return `${action.objectKey} を作る`;
    case 'comment':
      return `「${action.body.slice(0, 30)}」`;
    case 'webhook':
      return action.url;
    case 'aiJob':
      return `${action.provider} に「${action.prompt.slice(0, 30)}…」`;
  }
};

const defaultAction = (type: AutomationAction['type']): AutomationAction => {
  switch (type) {
    case 'setField':
      return { type, field: '', value: '' };
    case 'createRecord':
      return { type, objectKey: 'task', data: { title: '{{record.identifier}} の確認', status: 'todo' }, linkField: 'finding' };
    case 'comment':
      return { type, body: '' };
    case 'webhook':
      return { type, url: 'https://' };
    case 'aiJob':
      return { type, provider: 'any', prompt: '次の記録を読み、次に確かめることを 3 つ挙げてください。\n\n{{record}}', writeBack: { type: 'comment' } };
  }
};

const AutomationEditor = ({ onClose }: { onClose: () => void }) => {
  const { workspaceId, objects } = useWorkspace();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [event, setEvent] = useState<EventType>('record.created');
  const [objectKey, setObjectKey] = useState('finding');
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [actions, setActions] = useState<AutomationAction[]>([defaultAction('comment')]);
  const [dataText, setDataText] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const object = objects.find((candidate) => candidate.key === objectKey);

  const save = async () => {
    try {
      const prepared = actions.map((action, index) => {
        if (action.type === 'createRecord' && dataText[index] !== undefined) return { ...action, data: JSON.parse(dataText[index]!) };
        return action;
      });
      const result = await api<{ webhookSecret: string }>(`/w/${workspaceId}/automations`, {
        body: { name, enabled: true, trigger: { event, objectKey }, conditions, actions: prepared },
      });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'automations'] });
      if (prepared.some((action) => action.type === 'webhook')) setSecret(result.webhookSecret);
      else onClose();
    } catch (caught) {
      setError(caught instanceof SyntaxError ? '作る記録の中身が JSON になっていません' : caught instanceof ApiError ? caught.message : '保存できませんでした');
    }
  };

  if (secret) {
    return (
      <Modal title="Webhook の署名の鍵" onClose={onClose}>
        <p className="muted">受け取る側で <code>x-bench-signature</code>（HMAC-SHA256、`タイムスタンプ.本文`）を確かめるのに使います。この画面を閉じると二度と見られません。</p>
        <div className="secret">{secret}</div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button className="btn btn-primary" onClick={onClose}>控えました</button>
        </div>
      </Modal>
    );
  }

  const updateAction = (index: number, next: AutomationAction) => setActions(actions.map((action, position) => (position === index ? next : action)));

  return (
    <Modal title="自動化を作る" onClose={onClose}>
      <label className="label">名前</label>
      <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder="例: Critical の所見で作業を作る" />
      <label className="label">いつ</label>
      <div className="row">
        <select className="select" value={objectKey} onChange={(event) => setObjectKey(event.target.value)}>
          {objects.map((candidate) => (
            <option key={candidate.key} value={candidate.key}>{candidate.labelSingular}が</option>
          ))}
        </select>
        <select className="select" value={event} onChange={(event_) => setEvent(event_.target.value as EventType)}>
          {Object.entries(EVENT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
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
        <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setConditions([...conditions, { field: '', op: 'eq', value: '' }])}>
          <Plus /> 条件を足す
        </button>
      </div>
      <label className="label">すること（上から順に）</label>
      <div className="stack">
        {actions.map((action, index) => (
          <div key={index} className="card" style={{ cursor: 'default' }}>
            <div className="row">
              <select className="select" value={action.type} onChange={(event_) => updateAction(index, defaultAction(event_.target.value as AutomationAction['type']))}>
                {Object.entries(ACTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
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
                  <input className="input" placeholder="元の記録をつなぐ項目（例: finding）" value={action.linkField ?? ''} onChange={(event_) => updateAction(index, { ...action, linkField: event_.target.value || undefined })} />
                </div>
                <textarea className="textarea mono" style={{ minHeight: 80 }} value={dataText[index] ?? JSON.stringify(action.data, null, 2)} onChange={(event_) => setDataText({ ...dataText, [index]: event_.target.value })} />
              </>
            )}
            {action.type === 'comment' && (
              <textarea className="textarea" style={{ minHeight: 60 }} value={action.body} onChange={(event_) => updateAction(index, { ...action, body: event_.target.value })} placeholder="{{record.identifier}} などが使えます" />
            )}
            {action.type === 'webhook' && <input className="input" value={action.url} onChange={(event_) => updateAction(index, { ...action, url: event_.target.value })} />}
            {action.type === 'aiJob' && (
              <>
                <select className="select" value={action.provider} onChange={(event_) => updateAction(index, { ...action, provider: event_.target.value as typeof action.provider })}>
                  <option value="any">どれでも</option>
                  <option value="claude">Claude Code</option>
                  <option value="codex">Codex</option>
                  <option value="gemini">Gemini</option>
                </select>
                <textarea className="textarea" style={{ minHeight: 80 }} value={action.prompt} onChange={(event_) => updateAction(index, { ...action, prompt: event_.target.value })} />
                <span className="faint" style={{ fontSize: 12 }}>あなたの AI ランナーが、あなたのサブスクで処理します。</span>
              </>
            )}
          </div>
        ))}
        <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setActions([...actions, defaultAction('comment')])}>
          <Plus /> することを足す
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
        <button className="btn btn-ghost" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!name.trim()} onClick={() => void save()}>作る</button>
      </div>
    </Modal>
  );
};

export const AutomationsPage = () => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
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

  return (
    <>
      <div className="topbar">
        <h1><Workflow size={15} /> 自動化</h1>
        <span className="spacer" />
        {isAdmin && <button className="btn btn-primary" onClick={() => setEditing(true)}><Plus /> 作る</button>}
      </div>
      <div className="content">
        <div className="page">
          <p className="muted" style={{ marginTop: 0 }}>
            記録が作られた・変わった・コメントが付いた、などの出来事をきっかけに、項目の変更・記録の作成・Webhook・AI への依頼を自動で行います。自動化は作った人の権限で動きます。
          </p>
          {automations.data?.length === 0 && (
            <Empty image="/reflex/scenes/hero-iot-to-cloud.svg" title="自動化はまだありません">
              {isAdmin && <button className="btn btn-primary" onClick={() => setEditing(true)}><Plus /> 最初の自動化を作る</button>}
            </Empty>
          )}
          {automations.data?.map((automation) => (
            <div key={automation.id} className="card-block">
              <header>
                <Workflow size={15} color="var(--accent)" />
                <h2>{automation.name}</h2>
                <span className="spacer" style={{ flex: 1 }} />
                {isAdmin && (
                  <>
                    <label className="row muted" style={{ fontSize: 12 }}>
                      <input type="checkbox" checked={automation.enabled} onChange={() => toggle.mutate(automation)} /> 有効
                    </label>
                    <button className="btn btn-ghost icon-btn" onClick={() => window.confirm('この自動化を消しますか？') && remove.mutate(automation.id)}><Trash2 /></button>
                  </>
                )}
              </header>
              <div className="body stack">
                <div>
                  <strong>いつ:</strong> {objects.find((object) => object.key === automation.trigger.objectKey)?.labelSingular}が{EVENT_LABELS[automation.trigger.event]}
                  {automation.conditions.map((condition, index) => (
                    <span key={index} className="muted"> ・{condition.field} {OP_LABELS[condition.op]} {condition.value !== undefined ? JSON.stringify(condition.value) : ''}</span>
                  ))}
                </div>
                <div>
                  <strong>すること:</strong>{' '}
                  {automation.actions.map((action, index) => (
                    <span key={index} className="chip" style={{ marginRight: 4 }}>{ACTION_LABELS[action.type]}: {describeAction(action)}</span>
                  ))}
                </div>
                {automation.lastRun && (
                  <div className="faint" style={{ fontSize: 12 }}>
                    最後の実行: <span className={`status-pill ${automation.lastRun.status}`}>{automation.lastRun.status}</span> {automation.lastRun.detail} · {fullDate(automation.lastRun.createdAt)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      {editing && <AutomationEditor onClose={() => setEditing(false)} />}
    </>
  );
};
