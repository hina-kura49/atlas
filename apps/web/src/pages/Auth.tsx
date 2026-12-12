import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type Me } from '../api';
import { useMe } from '../context';
import { t } from '../i18n';

// Stripe のログイン画面の形（斜めの色の帯・白いカード・下に別の導線）。色は Reflex の紫
const AuthLayout = ({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) => (
  <div className="auth-page">
    <div className="auth-stripes" aria-hidden="true">
      <span className="l1" /><span className="l2" /><span className="l3" /><span className="r1" /><span className="r2" /><span className="r3" />
    </div>
    <div className="auth-inner">
      <Link to="/login" className="auth-brand"><img src="/logo.svg" alt="" /> Reflex Atlas</Link>
      <div className="auth-card">{children}</div>
      {footer && <div className="auth-switch">{footer}</div>}
      <div className="auth-legal">© Reflex Hardware Security</div>
    </div>
  </div>
);

const useSubmit = (action: () => Promise<void>) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : t('送れませんでした'));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit };
};

const afterLogin = async (queryClient: ReturnType<typeof useQueryClient>, navigate: ReturnType<typeof useNavigate>, next?: string, welcome = false) => {
  await queryClient.invalidateQueries({ queryKey: ['me'] });
  const me = await queryClient.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
  navigate(next ?? `/w/${me.workspaces[0]?.id ?? ''}${welcome ? '?welcome=1' : ''}`);
};

export const LoginPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const next = new URLSearchParams(location.search).get('next') ?? undefined;
  const { error, busy, submit } = useSubmit(async () => {
    await api('/auth/login', { body: { email, password } });
    await afterLogin(queryClient, navigate, next?.startsWith('/') && !next.startsWith('//') ? next : undefined);
  });
  return (
    <AuthLayout footer={<>{t('アカウントをお持ちでない場合は')} <Link to={`/signup${location.search}`} className="link">{t('ワークスペースを作る')}</Link></>}>
      <h1>{t('アカウントにログイン')}</h1>
      <form onSubmit={submit}>
        <label className="label" htmlFor="email">{t('メールアドレス')}</label>
        <input id="email" className="input" type="email" autoComplete="email" autoFocus required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label className="label" htmlFor="password">{t('パスワード')}</label>
        <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? t('ログインしています…') : t('ログイン')}</button>
      </form>
    </AuthLayout>
  );
};

export const SignupPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: '', email: '', password: '', workspaceName: '' });
  const next = new URLSearchParams(location.search).get('next') ?? undefined;
  const { error, busy, submit } = useSubmit(async () => {
    await api('/auth/signup', { body: form });
    await afterLogin(queryClient, navigate, next?.startsWith('/') && !next.startsWith('//') ? next : undefined, true);
  });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <AuthLayout footer={<>{t('アカウントをお持ちの場合は')} <Link to={`/login${location.search}`} className="link">{t('ログイン')}</Link></>}>
      <h1>{t('ワークスペースを作る')}</h1>
      <form onSubmit={submit}>
        <label className="label" htmlFor="name">{t('お名前')}</label>
        <input id="name" className="input" autoComplete="name" autoFocus required value={form.name} onChange={set('name')} />
        <label className="label" htmlFor="email">{t('メールアドレス')}</label>
        <input id="email" className="input" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        <label className="label" htmlFor="password">{t('パスワード')}</label>
        <input id="password" className="input" type="password" autoComplete="new-password" minLength={10} required value={form.password} onChange={set('password')} />
        <p className="auth-hint">{t('10 文字以上')}</p>
        <label className="label" htmlFor="workspace">{t('チーム・会社の名前')}</label>
        <input id="workspace" className="input" autoComplete="organization" required value={form.workspaceName} onChange={set('workspaceName')} />
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? t('作っています…') : t('ワークスペースを作る')}</button>
      </form>
    </AuthLayout>
  );
};

export const InvitePage = () => {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const invite = useQuery({ queryKey: ['invite', token], queryFn: () => api<{ workspaceName: string; role: string }>(`/invites/${token}`), retry: false });
  const { error, busy, submit } = useSubmit(async () => {
    const { workspaceId } = await api<{ workspaceId: string }>(`/invites/${token}/accept`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['me'] });
    navigate(`/w/${workspaceId}?welcome=1`);
  });
  const here = encodeURIComponent(`/invite/${token}`);
  return (
    <AuthLayout>
      <h1>{t('招待')}</h1>
      {invite.isError && <p className="error">{t('招待が見つからないか、期限が切れています。')}</p>}
      {invite.data && (
        <>
          <p>{t('「{workspace}」に招待されています。', { workspace: invite.data.workspaceName })}</p>
          {me.data ? (
            <form onSubmit={submit}>
              <p className="muted">{t('{email} として参加します。', { email: me.data.user.email })}</p>
              {error && <div className="error">{error}</div>}
              <button className="btn btn-primary" disabled={busy}>{t('参加する')}</button>
            </form>
          ) : (
            <p className="muted">
              <Link to={`/login?next=${here}`} className="link">{t('ログイン')}</Link> {t('するか、')}
              <Link to={`/signup?next=${here}`} className="link">{t('アカウントを作って')}</Link> {t('から参加してください。')}
            </p>
          )}
        </>
      )}
    </AuthLayout>
  );
};
