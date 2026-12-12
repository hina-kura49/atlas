import { FIELD_TYPES, TONES, type FieldType, type SelectOption } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useState } from 'react';
import { api, ApiError, type Role } from '../api';
import { useWorkspace } from '../context';
import { locale, t } from '../i18n';
import { Avatar, WORKSPACE_COLORS, WorkspaceMark } from '../ui';
import { IconPicker } from './Account';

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
      <div className="card-head"><h3>{t('メンバー@@list')}</h3></div>
      <table className="table" style={{ margin: '0 16px', width: 'calc(100% - 32px)' }}>
        <tbody>
          {members.map((member) => (
            <tr key={member.id}>
              <td><span className="row" style={{ gap: 8 }}><Avatar member={member} /> {member.name}</span></td>
              <td className="muted">{member.email}</td>
              <td>
                {isAdmin && member.role !== 'owner' && member.id !== me.user.id ? (
                  <select className="select" style={{ width: 'auto' }} value={member.role} onChange={(event) => setRole.mutate({ id: member.id, role: event.target.value as Role })}>
                    {(['admin', 'member', 'viewer'] as Role[]).map((role) => <option key={role} value={role}>{t(ROLE_LABELS[role])}</option>)}
                  </select>
                ) : (
                  t(ROLE_LABELS[member.role])
                )}
              </td>
              <td style={{ textAlign: 'right' }}>
                {isAdmin && member.role !== 'owner' && member.id !== me.user.id && (
                  <button className="btn btn-ghost icon-btn" onClick={() => window.confirm(t('{name} さんを外しますか？', { name: member.name })) && remove.mutate(member.id)}><Trash2 /></button>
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
              {(['admin', 'member', 'viewer'] as Role[]).map((role) => <option key={role} value={role}>{t('{role}として', { role: t(ROLE_LABELS[role]) })}</option>)}
            </select>
            <button className="btn" onClick={() => invite.mutate()}><Plus /> {t('招待のリンクを作る')}</button>
          </div>
          {inviteUrl && (
            <>
              <div className="secret">{inviteUrl}</div>
              <span className="subdued" style={{ fontSize: 12 }}>{t('7 日間・1 回だけ使えます。')}</span>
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
      setError(caught instanceof ApiError ? caught.message : t('足せませんでした'));
    }
  };
  const remove = async (fieldKey: string) => {
    if (!window.confirm(t('この項目を消しますか？（記録に入っている値は残りますが、表示されなくなります）'))) return;
    await api(`/w/${workspaceId}/objects/${objectKey}/fields/${fieldKey}`, { method: 'DELETE' });
    await invalidate();
  };
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head">
        <h3>{t('項目@@list')}</h3>
        <select className="select" style={{ width: 'auto', marginLeft: 'auto' }} value={objectKey} onChange={(event) => setObjectKey(event.target.value)}>
          {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{candidate.labelPlural}</option>)}
        </select>
      </div>
      <table className="table" style={{ margin: '0 16px', width: 'calc(100% - 32px)' }}>
        <thead><tr><th>{t('名前')}</th><th>{t('キー')}</th><th>{t('種類')}</th><th /></tr></thead>
        <tbody>
          {object?.fields.map((field) => (
            <tr key={field.key}>
              <td>{field.label}{field.required && <span className="subdued">{t('（必須）')}</span>}</td>
              <td className="mono subdued">{field.key}</td>
              <td className="muted">{t(TYPE_LABELS[field.type])}{field.config.relationObject ? ` → ${field.config.relationObject}` : ''}</td>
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
            <input className="input" placeholder={t('名前（例: チップの型番）')} value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} />
            <input className="input mono" placeholder={t('キー（例: chipModel）')} value={form.key} onChange={(event) => setForm({ ...form, key: event.target.value })} />
            <select className="select" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as FieldType })}>
              {FIELD_TYPES.map((type) => <option key={type} value={type}>{t(TYPE_LABELS[type])}</option>)}
            </select>
          </div>
          {(form.type === 'select' || form.type === 'multiSelect') && (
            <textarea className="textarea mono" style={{ minHeight: 80 }} placeholder={`${t('1 行に 1 つ。「値:表示名」')}\nesp32:ESP32\nnrf52:nRF52`} value={form.options} onChange={(event) => setForm({ ...form, options: event.target.value })} />
          )}
          {form.type === 'relation' && (
            <select className="select" value={form.relationObject} onChange={(event) => setForm({ ...form, relationObject: event.target.value })}>
              {objects.map((candidate) => <option key={candidate.key} value={candidate.key}>{t('{object}につなぐ', { object: candidate.labelSingular })}</option>)}
            </select>
          )}
          {error && <div className="error">{error}</div>}
          <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!form.key || !form.label} onClick={() => void add()}><Plus /> {t('項目を足す')}</button>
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
      setError(caught instanceof ApiError ? caught.message : t('作れませんでした'));
    }
  };
  return (
    <div className="card" style={{ marginBottom: 24 }}>
      <div className="card-head"><h3>{t('オブジェクトを足す')}</h3></div>
      <div className="card-body stack">
        <p className="muted" style={{ margin: 0 }}>{t('案件・対象機器・所見・作業のほかに、独自の種類の記録を作れます（例: 機材・CVE 申請・顧客）。')}</p>
        <div className="row">
          <input className="input" placeholder={t('名前（例: 機材）')} value={form.labelSingular} onChange={(event) => setForm({ ...form, labelSingular: event.target.value })} />
          <input className="input mono" placeholder={t('キー（例: equipment）')} value={form.key} onChange={(event) => setForm({ ...form, key: event.target.value })} />
          <input className="input mono" placeholder={t('略号（例: EQP）')} value={form.prefix} onChange={(event) => setForm({ ...form, prefix: event.target.value.toUpperCase() })} />
        </div>
        {error && <div className="error">{error}</div>}
        <button className="btn" style={{ alignSelf: 'flex-start' }} disabled={!form.key || !form.labelSingular || !form.prefix} onClick={() => void create()}><Plus /> {t('作る')}</button>
      </div>
    </div>
  );
};

type McpToken = { id: string; name: string; lastUsedAt: string | null; createdAt: string };

const when = (value: string | null) => (value ? new Date(value).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' }) : t('まだ使っていません'));

// Claude Code・Codex・Gemini CLI などから、このワークスペースを自分の権限で動かすための鍵
const Mcp = () => {
  const { workspaceId, me } = useWorkspace();
  const workspace = me.workspaces.find((item) => item.id === workspaceId) ?? { name: '' };
  const queryClient = useQueryClient();
  const tokens = useQuery({ queryKey: [workspaceId, 'mcp-tokens'], queryFn: () => api<McpToken[]>(`/w/${workspaceId}/mcp-tokens`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'mcp-tokens'] });
  const [name, setName] = useState('Claude Code');
  const [created, setCreated] = useState<string | null>(null);
  const create = useMutation({ mutationFn: () => api<{ token: string }>(`/w/${workspaceId}/mcp-tokens`, { body: { name } }), onSuccess: (result) => { setCreated(result.token); void refresh(); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/w/${workspaceId}/mcp-tokens/${id}`, { method: 'DELETE' }), onSuccess: refresh });
  const url = `${window.location.origin}/api/mcp`;
  const serverName = `reflex-atlas-${workspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace'}`;
  const key = created ?? t('<鍵>');
  const commands = [
    { label: 'Claude Code', text: `claude mcp add --transport http ${serverName} ${url} --header "Authorization: Bearer ${key}"` },
    { label: t('Codex（~/.codex/config.toml）'), text: `[mcp_servers.${serverName.replace(/-/g, '_')}]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${key}" }` },
    { label: t('Gemini CLI（~/.gemini/settings.json の mcpServers）'), text: `"${serverName}": { "httpUrl": "${url}", "headers": { "Authorization": "Bearer ${key}" } }` },
  ];
  return (
    <>
      <div className="card" style={{ marginBottom: 24 }}>
        <div className="card-head"><h3>{t('MCP の鍵')}</h3></div>
        <div style={{ padding: '0 16px 16px' }}>
          <p className="muted" style={{ marginBottom: 12 }}>
            {t('手元の Claude Code・Codex・Gemini CLI から、このワークスペースの案件・所見・作業を、あなたの権限で読み書きできるようにします。鍵はこのワークスペースとあなたに結びつき、メンバーから外れると使えなくなります。')}
          </p>
          <div className="row" style={{ gap: 8 }}>
            <input className="input" style={{ maxWidth: 240 }} value={name} onChange={(event) => setName(event.target.value)} placeholder={t('鍵の名前（例: 仕事の Mac）')} />
            <button className="btn btn-primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()}><Plus /> {t('鍵を作る')}</button>
          </div>
          {created && <p className="notice" style={{ marginTop: 12 }}>{t('鍵はいまだけ表示します。下のコマンドに入っているので、そのまま手元で実行してください。')}</p>}
          {(tokens.data?.length ?? 0) > 0 && (
            <table className="table" style={{ marginTop: 12 }}>
              <tbody>
                {tokens.data!.map((token) => (
                  <tr key={token.id}>
                    <td>{token.name}</td>
                    <td className="muted">{t('作成 {date}', { date: when(token.createdAt) })}</td>
                    <td className="muted">{t('最後に使用 {date}', { date: when(token.lastUsedAt) })}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-ghost icon-btn" title={t('鍵を消す')} onClick={() => window.confirm(t('鍵「{name}」を消しますか？この鍵を使っている CLI は動かなくなります', { name: token.name })) && remove.mutate(token.id)}><Trash2 /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3>{t('つなぎ方')}</h3></div>
        <div style={{ padding: '0 16px 16px', display: 'grid', gap: 14 }}>
          {commands.map((command) => (
            <div key={command.label}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontWeight: 500 }}>{command.label}</span>
                <button className="btn btn-ghost" onClick={() => void navigator.clipboard.writeText(command.text)}><Copy /> {t('写す')}</button>
              </div>
              <pre className="code-block">{command.text}</pre>
            </div>
          ))}
          <p className="muted">{t('つないだら「PRJ-5 の High の所見を見て、作業に分けて」のように頼めます。道具: get_workspace・list_records・get_record・create_record・update_record・delete_record・add_comment。')}</p>
        </div>
      </div>
    </>
  );
};

// ワークスペースの見た目（名前・アイコン・色）
const WorkspaceLook = () => {
  const { workspaceId, me, isAdmin } = useWorkspace();
  const queryClient = useQueryClient();
  const workspace = me.workspaces.find((item) => item.id === workspaceId)!;
  const [name, setName] = useState(workspace.name);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/w/${workspaceId}/workspace`, { method: 'PATCH', body });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      setMessage(t('保存しました'));
    } catch (caught) {
      setMessage(caught instanceof ApiError ? caught.message : t('保存できませんでした'));
    } finally {
      setBusy(false);
    }
  };
  if (!isAdmin) return <p className="muted">{t('ワークスペースの見た目は、管理者と所有者が変えられます。')}</p>;
  return (
    <section className="settings-section">
      <h2>{t('ワークスペース')}</h2>
      <p className="muted">{t('左上の切り替えに出ます。メンバー全員に同じものが見えます。')}</p>
      <div className="settings-row">
        <span className="settings-label">{t('アイコン')}</span>
        <IconPicker preview={<WorkspaceMark workspace={workspace} size={56} />} busy={busy} onPick={(icon) => save({ icon })} onRemove={workspace.icon ? () => save({ icon: null }) : undefined} />
      </div>
      {!workspace.icon && (
        <div className="settings-row">
          <span className="settings-label">{t('色')}</span>
          <div className="swatches">
            {WORKSPACE_COLORS.map((color) => (
              <button key={color} type="button" className={`swatch ${workspace.color === color ? 'on' : ''}`} style={{ background: color }} aria-label={color} disabled={busy} onClick={() => void save({ color })} />
            ))}
            {workspace.color && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void save({ color: null })}>{t('名前から決める')}</button>}
          </div>
        </div>
      )}
      <form className="settings-row" onSubmit={(event) => { event.preventDefault(); void save({ name }); }}>
        <label className="settings-label" htmlFor="workspace-look-name">{t('名前')}</label>
        <div className="row" style={{ gap: 8, flex: 1 }}>
          <input id="workspace-look-name" className="input" style={{ maxWidth: 320 }} maxLength={80} value={name} onChange={(event) => { setName(event.target.value); setMessage(null); }} />
          <button className="btn btn-primary" disabled={busy || !name.trim() || name === workspace.name}>{t('保存')}</button>
        </div>
      </form>
      {message && <p className="muted" style={{ fontSize: 13 }}>{message}</p>}
    </section>
  );
};

export const SettingsPage = () => {
  const { isAdmin } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = (searchParams.get('tab') as 'workspace' | 'members' | 'fields' | 'mcp' | null) ?? 'workspace';
  const setTab = (next: string) => setSearchParams({ tab: next });
  return (
    <div className="page page-narrow">
      <div className="page-head"><h1 className="page-title">{t('設定')}</h1></div>
      <div className="tabs">
        <button className={`tab ${tab === 'workspace' ? 'active' : ''}`} onClick={() => setTab('workspace')}>{t('ワークスペース')}</button>
        <button className={`tab ${tab === 'members' ? 'active' : ''}`} onClick={() => setTab('members')}>{t('メンバー@@list')}</button>
        <button className={`tab ${tab === 'fields' ? 'active' : ''}`} onClick={() => setTab('fields')}>{t('データの形')}</button>
        <button className={`tab ${tab === 'mcp' ? 'active' : ''}`} onClick={() => setTab('mcp')}>MCP</button>
      </div>
      {tab === 'workspace' && <WorkspaceLook />}
      {tab === 'members' && <Members />}
      {tab === 'mcp' && <Mcp />}
      {tab === 'fields' && (
        <>
          <Fields />
          {isAdmin && <NewObject />}
        </>
      )}
      <p className="help">
        {t('図版: Reflex Design（Reflex Hardware Security, CC BY 4.0）。画面の部品の値: Stripe の UI Toolkit を作り変えたもの（CC BY 4.0）。')}
      </p>
    </div>
  );
};
