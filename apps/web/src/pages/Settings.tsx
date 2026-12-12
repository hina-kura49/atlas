import { FIELD_TYPES, TONES, type FieldType, type SelectOption } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { usePublicSettings, type PublicSettings } from '../dashboard';
import { useState } from 'react';
import { api, ApiError, type Role } from '../api';
import { useWorkspace } from '../context';
import { fullDate } from '../ui';

const ROLE_LABELS: Record<Role, string> = { owner: '所有者', admin: '管理者', member: 'メンバー', viewer: '閲覧のみ' };
const TYPE_LABELS: Record<FieldType, string> = {
  text: '文字', longText: '長い文（Markdown）', number: '数', boolean: 'はい・いいえ', date: '日付',
  select: '選択', multiSelect: '複数選択', user: 'メンバー', relation: '他の記録', url: 'URL',
};

// 「value:表示名」を 1 行ずつ書いてもらう
const parseOptions = (text: string): SelectOption[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [value, label] = line.includes(':') ? line.split(/:(.*)/s) : [line, line];
      return { value: value!.trim(), label: (label ?? value!).trim(), tone: TONES[(index + 1) % TONES.length]! };
    });

const useInvalidate = () => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: [workspaceId] });
};

const Members = () => {
  const { workspaceId, members, isAdmin, me } = useWorkspace();
  const invalidate = useInvalidate();
  const [inviteRole, setInviteRole] = useState<Role>('member');
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const setRole = useMutation({ mutationFn: ({ id, role }: { id: string; role: Role }) => api(`/w/${workspaceId}/members/${id}`, { method: 'PATCH', body: { role } }), onSuccess: invalidate });
  const remove = useMutation({ mutationFn: (id: string) => api(`/w/${workspaceId}/members/${id}`, { method: 'DELETE' }), onSuccess: invalidate });
  const invite = useMutation({ mutationFn: () => api<{ url: string }>(`/w/${workspaceId}/invites`, { body: { role: inviteRole } }), onSuccess: (result) => setInviteUrl(result.url) });
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head"><h3>メンバー</h3></div>
      <table className="table" style={{ margin: '0 16px', width: 'calc(100% - 32px)' }}>
        <tbody>
          {members.map((member) => (
            <tr key={member.id}>
              <td><span className="avatar">{member.name.slice(0, 1)}</span> {member.name}</td>
              <td className="muted">{member.email}</td>
              <td>
                {isAdmin && member.role !== 'owner' && member.id !== me.user.id ? (
                  <select className="select" style={{ width: 'auto' }} value={member.role} onChange={(event) => setRole.mutate({ id: member.id, role: event.target.value as Role })}>
                    {(['admin', 'member', 'viewer'] as Role[]).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}</option>)}
                  </select>
                ) : (
                  ROLE_LABELS[member.role]
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                {isAdmin && member.role !== 'owner' && member.id !== me.user.id && (
                  <button className="btn btn-ghost icon-btn" onClick={() => window.confirm(`${member.name} さんを外しますか？`) && remove.mutate(member.id)}><Trash2 /></button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {isAdmin && (
        <div className="card-body stack">
          <div className="row">
            <select className="select" style={{ width: 'auto' }} value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}>
              {(['admin', 'member', 'viewer'] as Role[]).map((role) => <option key={role} value={role}>{ROLE_LABELS[role]}として</option>)}
            </select>
            <button className="btn" onClick={() => invite.mutate()}><Plus /> 招待のリンクを作る</button>
          </div>
          {inviteUrl && (
            <>
              <div className="secret">{inviteUrl}</div>
              <span className="subdued" style={{ fontSize: 12 }}>7 日間・1 回だけ使えます。</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};

const Fields = () => {
  const { workspaceId, objects, isAdmin } = useWorkspace();
  const invalidate = useInvalidate();
  const [objectKey, setObjectKey] = useState(objects[0]?.key ?? '');
  const [form, setForm] = useState({ key: '', label: '', type: 'text' as FieldType, options: '', relationObject: objects[0]?.key ?? '' });
  const [error, setError] = useState<string | null>(null);
  const object = objects.find((candidate) => candidate.key === objectKey);
  const add = async () => {
    setError(null);
    try {
      await api(`/w/${workspaceId}/objects/${objectKey}/fields`, {
        body: {
          key: form.key,
          label: form.label,
          type: form.type,
          ...(form.type === 'select' || form.type === 'multiSelect' ? { options: parseOptions(form.options) } : {}),
          ...(form.type === 'relation' ? { relationObject: form.relationObject } : {}),
        },
      });
      setForm({ ...form, key: '', label: '', options: '' });
      await invalidate();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : '足せませんでした');
    }
  };
  const remove = async (fieldKey: string) => {
    if (!window.confirm('この項目を消しますか？（記録に入っている値は残りますが、表示されなくなります）')) return;
    await api(`/w/${workspaceId}/objects/${objectKey}/fields/${fieldKey}`, { method: 'DELETE' });
    await invalidate();
  };
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head">
        <h3>項目</h3>
        <select className="select" style={{ width: 'auto', marginLeft: 'auto' }} value={objectKey} onChange={(event) => setObjectKey(event.target.value)}>
          {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.labelPlural}</option>)}
        </select>
      </div>
      <table className="table" style={{ margin: '0 16px', width: 'calc(100% - 32px)' }}>
        <thead><tr><th>名前</th><th>キー</th><th>種類</th><th /></tr></thead>
        <tbody>
          {object?.fields.map((field) => (
            <tr key={field.key}>
              <td>{field.label}{field.required && <span className="subdued">（必須）</span>}</td>
              <td className="mono subdued">{field.key}</td>
              <td className="muted">{TYPE_LABELS[field.type]}{field.config.relationObject ? ` → ${field.config.relationObject}` : ''}</td>
              <td style={{ textAlign: 'right' }}>
                {isAdmin && !field.isStandard && <button className="btn btn-ghost icon-btn" onClick={() => void remove(field.key)}><Trash2 /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {isAdmin && (
        <div className="card-body stack">
          <div className="row">
            <input className="input" placeholder="名前（例: チップの型番）" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} />
            <input className="input mono" placeholder="キー（例: chipModel）" value={form.key} onChange={(event) => setForm({ ...form, key: event.target.value })} />
            <select className="select" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as FieldType })}>
              {FIELD_TYPES.map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
            </select>
          </div>
          {(form.type === 'select' || form.type === 'multiSelect') && (
            <textarea className="textarea mono" style={{ minHeight: 80 }} placeholder={'1 行に 1 つ。「値:表示名」\nesp32:ESP32\nnrf52:nRF52'} value={form.options} onChange={(event) => setForm({ ...form, options: event.target.value })} />
          )}
          {form.type === 'relation' && (
            <select className="select" value={form.relationObject} onChange={(event) => setForm({ ...form, relationObject: event.target.value })}>
              {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.labelSingular}につなぐ</option>)}
            </select>
          )}
          {error && <div className="error">{error}</div>}
          <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!form.key || !form.label} onClick={() => void add()}><Plus /> 項目を足す</button>
        </div>
      )}
    </div>
  );
};

const NewObject = () => {
  const { workspaceId } = useWorkspace();
  const invalidate = useInvalidate();
  const [form, setForm] = useState({ key: '', labelSingular: '', prefix: '' });
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    setError(null);
    try {
      await api(`/w/${workspaceId}/objects`, { body: { ...form, labelPlural: form.labelSingular } });
      setForm({ key: '', labelSingular: '', prefix: '' });
      await invalidate();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : '作れませんでした');
    }
  };
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head"><h3>オブジェクトを足す</h3></div>
      <div className="card-body stack">
        <p className="muted" style={{ margin: 0 }}>案件・対象機器・所見・作業のほかに、独自の種類の記録を作れます（例: 機材・CVE 申請・顧客）。</p>
        <div className="row">
          <input className="input" placeholder="名前（例: 機材）" value={form.labelSingular} onChange={(event) => setForm({ ...form, labelSingular: event.target.value })} />
          <input className="input mono" placeholder="キー（例: equipment）" value={form.key} onChange={(event) => setForm({ ...form, key: event.target.value })} />
          <input className="input mono" placeholder="略号（例: EQP）" value={form.prefix} onChange={(event) => setForm({ ...form, prefix: event.target.value.toUpperCase() })} />
        </div>
        {error && <div className="error">{error}</div>}
        <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!form.key || !form.labelSingular || !form.prefix} onClick={() => void create()}><Plus /> 作る</button>
      </div>
    </div>
  );
};

const ApiTokens = () => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const tokens = useQuery({ queryKey: [workspaceId, 'api-tokens'], queryFn: () => api<{ id: string; name: string; lastUsedAt: string | null; createdAt: string }[]>(`/w/${workspaceId}/api-tokens`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'api-tokens'] });
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head"><KeyRound size={14} /><h3>API トークン</h3></div>
      <div className="card-body stack">
        <p className="muted" style={{ margin: 0 }}>
          スクリプトや CI から <code>Authorization: Bearer …</code> で <code>/api/w/{workspaceId}/…</code> を呼べます。権限はあなたと同じで、このワークスペースの中だけで使えます。
        </p>
        {tokens.data?.map((item) => (
          <div key={item.id} className="file-row">
            <KeyRound size={13} className="muted" /> {item.name}
            <span className="subdued">作成 {fullDate(item.createdAt)}・最後の利用 {item.lastUsedAt ? fullDate(item.lastUsedAt) : 'なし'}</span>
            <button className="btn btn-ghost icon-btn" style={{ marginLeft: 'auto' }} onClick={async () => { await api(`/w/${workspaceId}/api-tokens/${item.id}`, { method: 'DELETE' }); await refresh(); }}><Trash2 /></button>
          </div>
        ))}
        {token && <div className="secret">{token}</div>}
        <form className="row" onSubmit={async (event) => { event.preventDefault(); const result = await api<{ token: string }>(`/w/${workspaceId}/api-tokens`, { body: { name } }); setToken(result.token); setName(''); await refresh(); }}>
          <input className="input" style={{ maxWidth: 280 }} placeholder="用途（例: fwsift の取り込み）" value={name} onChange={(event) => setName(event.target.value)} />
          <button className="btn" disabled={!name.trim()}><Plus /> 作る</button>
        </form>
      </div>
    </div>
  );
};

const PublicPageSettings = () => {
  const { workspaceId, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const settings = usePublicSettings();
  const [form, setForm] = useState<PublicSettings | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const current = form ?? settings.data;
  if (!current) return null;
  const save = async () => {
    setMessage(null);
    try {
      await api(`/w/${workspaceId}/public-page`, { method: 'PUT', body: { ...current, slug: current.slug?.trim() || null } });
      await queryClient.invalidateQueries({ queryKey: [workspaceId, 'public-page'] });
      setForm(null);
      setMessage('保存しました');
    } catch (caught) {
      setMessage(caught instanceof ApiError ? caught.message : '保存できませんでした');
    }
  };
  const set = (patch: Partial<PublicSettings>) => setForm({ ...current, ...patch });
  const url = current.slug ? `${location.origin}/p/${current.slug}` : null;
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head"><Globe size={14} /><h3>公開ページと開示の方針</h3></div>
      <div className="card-body stack">
        <p className="muted">
          報告のうち「公開ページに出す」にしたものだけが、ログインなしのページに載ります。「中身を公開してよい」にするまでは、製品・状態・報告した日だけを出し、題名・説明・深刻度・CVE は伏せます。候補と終了の報告は出ません。メモ・相手の番号・次の一手は出ません。
        </p>
        <label className="row"><input type="checkbox" disabled={!isAdmin} checked={current.enabled} onChange={(event) => set({ enabled: event.target.checked })} style={{ accentColor: 'var(--brand)' }} /> 公開ページを出す</label>
        <label className="label" style={{ margin: 0 }}>URL の名前</label>
        <div className="row"><span className="subdued mono">/p/</span><input className="input mono" style={{ maxWidth: 280 }} disabled={!isAdmin} placeholder="例: reflex-hs" value={current.slug ?? ''} onChange={(event) => set({ slug: event.target.value })} /></div>
        {url && current.enabled && <a className="link" href={url} target="_blank" rel="noreferrer">{url}</a>}
        <label className="label" style={{ margin: 0 }}>ページの題名</label>
        <input className="input" disabled={!isAdmin} placeholder="空ならワークスペースの名前" value={current.title} onChange={(event) => set({ title: event.target.value })} />
        <label className="label" style={{ margin: 0 }}>開示の方針（Markdown）</label>
        <textarea className="textarea mono" style={{ minHeight: 200 }} disabled={!isAdmin} value={current.policy} onChange={(event) => set({ policy: event.target.value })}
          placeholder={'## 開示の方針\n\n- 見つけた脆弱性は、まず作り手に非公開で知らせます。\n- 報告から 90 日たつか、修正が出たときに公開します。'} />
        {isAdmin && (
          <div className="row">
            <button className="btn btn-primary" disabled={!form} onClick={() => void save()}>保存</button>
            {message && <span className="muted">{message}</span>}
          </div>
        )}
      </div>
    </div>
  );
};

export const SettingsPage = () => {
  const { isAdmin, canEdit } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as 'members' | 'fields' | 'api' | 'public' | null) ?? 'members';
  const setTab = (next: string) => setSearchParams({ tab: next });
  return (
    <div className="page page-narrow">
      <div className="page-head"><h1 className="page-title">設定</h1></div>
      <div className="tabs">
        <button className={`tab ${tab === 'members' ? 'active' : ''}`} onClick={() => setTab('members')}>メンバー</button>
        <button className={`tab ${tab === 'fields' ? 'active' : ''}`} onClick={() => setTab('fields')}>データの形</button>
        <button className={`tab ${tab === 'public' ? 'active' : ''}`} onClick={() => setTab('public')}>公開ページ</button>
        {canEdit && <button className={`tab ${tab === 'api' ? 'active' : ''}`} onClick={() => setTab('api')}>API</button>}
      </div>
      {tab === 'members' && <Members />}
      {tab === 'fields' && (
        <>
          <Fields />
          {isAdmin && <NewObject />}
        </>
      )}
      {tab === 'public' && <PublicPageSettings />}
      {tab === 'api' && canEdit && <ApiTokens />}
      <p className="help">
        図版: Reflex Design（Reflex Hardware Security, CC BY 4.0）。画面の部品の値: Stripe の UI Toolkit を作り変えたもの（CC BY 4.0）。
      </p>
    </div>
  );
};
