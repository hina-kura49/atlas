import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError, type Me } from '../api';
import { useMe } from '../context';

const AuthLayout = ({ children }: { children: React.ReactNode }) => (
  <div className="auth-page">
    <div className="auth-art">
      <img className="scene" src="/reflex/scenes/hero-uart-debug.svg" alt="" />
      <p>案件・対象機器・所見・作業を一つの場所で。自動化と AI で、診断の手を止めない。</p>
      <img className="probe" src="/probe/hero.svg" alt="" />
    </div>
    <div className="auth-form">
      <div className="brand">
        <img src="/probe/simple-light.svg" alt="" /> Reflex Bench
      </div>
      {children}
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
      setError(caught instanceof ApiError ? caught.message : '送れませんでした');
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, submit };
};

const afterLogin = async (queryClient: ReturnType<typeof useQueryClient>, navigate: ReturnType<typeof useNavigate>, next?: string) => {
  await queryClient.invalidateQueries({ queryKey: ['me'] });
  const me = await queryClient.fetchQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });
  navigate(next ?? `/w/${me.workspaces[0]?.id ?? ''}`);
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
    <AuthLayout>
      <h1>ログイン</h1>
      <p className="muted">
        はじめての方は <Link to="/signup" style={{ color: 'var(--accent)' }}>ワークスペースを作る</Link>
      </p>
      <form onSubmit={submit}>
        <label className="label">メールアドレス</label>
        <input className="input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label className="label">パスワード</label>
        <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>ログイン</button>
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
    await afterLogin(queryClient, navigate, next?.startsWith('/') && !next.startsWith('//') ? next : undefined);
  });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  return (
    <AuthLayout>
      <h1>ワークスペースを作る</h1>
      <p className="muted">
        登録済みの方は <Link to="/login" style={{ color: 'var(--accent)' }}>ログイン</Link>
      </p>
      <form onSubmit={submit}>
        <label className="label">お名前</label>
        <input className="input" required value={form.name} onChange={set('name')} />
        <label className="label">メールアドレス</label>
        <input className="input" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        <label className="label">パスワード（10 文字以上）</label>
        <input className="input" type="password" autoComplete="new-password" minLength={10} required value={form.password} onChange={set('password')} />
        <label className="label">チーム・会社の名前</label>
        <input className="input" required value={form.workspaceName} onChange={set('workspaceName')} />
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>作る</button>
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
    navigate(`/w/${workspaceId}`);
  });
  const here = encodeURIComponent(`/invite/${token}`);
  return (
    <AuthLayout>
      <h1>招待</h1>
      {invite.isError && <p className="error">招待が見つからないか、期限が切れています。</p>}
      {invite.data && (
        <>
          <p>「{invite.data.workspaceName}」に招待されています。</p>
          {me.data ? (
            <form onSubmit={submit}>
              <p className="muted">{me.data.user.email} として参加します。</p>
              {error && <div className="error">{error}</div>}
              <button className="btn btn-primary" disabled={busy}>参加する</button>
            </form>
          ) : (
            <p className="muted">
              <Link to={`/login?next=${here}`} style={{ color: 'var(--accent)' }}>ログイン</Link> するか、
              <Link to={`/signup?next=${here}`} style={{ color: 'var(--accent)' }}>アカウントを作って</Link> から参加してください。
            </p>
          )}
        </>
      )}
    </AuthLayout>
  );
};
