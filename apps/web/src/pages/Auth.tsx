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
    <AuthLayout footer={<>{t('アカウントをお持ちでない場合は')} <Link to={location.search.includes('invite') ? `/signup${location.search}` : '/apply'} className="link">{location.search.includes('invite') ? t('アカウントを作る') : t('先行利用を申し込む')}</Link></>}>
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

// 登録。承認のリンク（?code=）か、招待（?next=/invite/…）から来たときだけ作れる
export const SignupPage = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const params = new URLSearchParams(location.search);
  const code = params.get('code') ?? undefined;
  const next = params.get('next') ?? undefined;
  const invite = /^\/invite\/([\w-]+)$/.exec(next ?? '')?.[1];
  const config = useQuery({ queryKey: ['auth-config'], queryFn: () => api<{ openSignup: boolean }>('/auth/config') });
  const access = useQuery({ queryKey: ['access-code', code], queryFn: () => api<{ name: string; email: string; company: string }>(`/access-codes/${code}`), enabled: !!code, retry: false });
  const [form, setForm] = useState({ name: '', email: '', password: '', workspaceName: '' });
  const [filled, setFilled] = useState(false);
  if (access.data && !filled) {
    setFilled(true);
    setForm({ ...form, name: access.data.name, email: access.data.email, workspaceName: access.data.company });
  }
  const { error, busy, submit } = useSubmit(async () => {
    const { workspaceId } = await api<{ workspaceId: string }>('/auth/signup', { body: { ...form, workspaceName: invite ? undefined : form.workspaceName, code, invite } });
    await queryClient.invalidateQueries({ queryKey: ['me'] });
    navigate(`/w/${workspaceId}?welcome=1`);
  });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });
  const footer = <>{t('アカウントをお持ちの場合は')} <Link to={`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`} className="link">{t('ログイン')}</Link></>;
  if (config.isLoading || (code && access.isLoading)) return <AuthLayout footer={footer}>{null}</AuthLayout>;
  if (code && access.isError) {
    return (
      <AuthLayout footer={footer}>
        <h1>{t('登録のリンクが使えません')}</h1>
        <p className="muted">{t('リンクが見つからないか、期限が切れています。お手数ですが、もう一度申し込むか、届いたメールに返信してください。')}</p>
        <Link to="/apply" className="btn btn-primary">{t('先行利用を申し込む')}</Link>
      </AuthLayout>
    );
  }
  // ?operator は運営が最初のアカウントを作るとき（サーバーは運営のアドレスだけ通す）
  if (!code && !invite && !config.data?.openSignup && !params.has('operator')) {
    return (
      <AuthLayout footer={footer}>
        <h1>{t('いまは申し込み制です')}</h1>
        <p className="muted">{t('Reflex Atlas は先行して使う方を募集しています。申し込みを確かめたあと、登録のリンクをメールでお送りします。')}</p>
        <Link to="/apply" className="btn btn-primary">{t('先行利用を申し込む')}</Link>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout footer={footer}>
      <h1>{invite ? t('アカウントを作る') : t('ワークスペースを作る')}</h1>
      <form onSubmit={submit}>
        <label className="label" htmlFor="name">{t('お名前')}</label>
        <input id="name" className="input" autoComplete="name" autoFocus required value={form.name} onChange={set('name')} />
        <label className="label" htmlFor="email">{t('メールアドレス')}</label>
        <input id="email" className="input" type="email" autoComplete="email" required readOnly={!!code} value={form.email} onChange={set('email')} />
        <label className="label" htmlFor="password">{t('パスワード')}</label>
        <input id="password" className="input" type="password" autoComplete="new-password" minLength={10} required value={form.password} onChange={set('password')} />
        <p className="auth-hint">{t('10 文字以上')}</p>
        {!invite && (
          <>
            <label className="label" htmlFor="workspace">{t('チーム・会社の名前')}</label>
            <input id="workspace" className="input" autoComplete="organization" required value={form.workspaceName} onChange={set('workspaceName')} />
          </>
        )}
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? t('作っています…') : invite ? t('アカウントを作って参加する') : t('ワークスペースを作る')}</button>
      </form>
    </AuthLayout>
  );
};

// 先行利用の申し込み。運営に知らせが届き、承認すると登録のリンクをメールで送る
export const ApplyPage = () => {
  const [form, setForm] = useState({ name: '', email: '', company: '', role: '', useCase: '' });
  const [done, setDone] = useState(false);
  const { error, busy, submit } = useSubmit(async () => {
    await api('/access-requests', { body: form });
    setDone(true);
  });
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [key]: event.target.value });
  const footer = <>{t('アカウントをお持ちの場合は')} <Link to="/login" className="link">{t('ログイン')}</Link></>;
  if (done) {
    return (
      <AuthLayout footer={footer}>
        <h1>{t('申し込みを受け付けました')}</h1>
        <p className="muted">{t('ありがとうございます。2 営業日以内に、{email} へ登録のリンクをお送りします。', { email: form.email })}</p>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout footer={footer}>
      <h1>{t('先行利用を申し込む')}</h1>
      <p className="muted auth-lead">{t('Reflex Atlas は、ハードウェアの脆弱性診断の案件・対象・所見をひとつにまとめる道具です。いまは先行して使う方を募集しています。')}</p>
      <form onSubmit={submit}>
        <label className="label" htmlFor="name">{t('お名前')}</label>
        <input id="name" className="input" autoComplete="name" autoFocus required maxLength={80} value={form.name} onChange={set('name')} />
        <label className="label" htmlFor="email">{t('仕事のメールアドレス')}</label>
        <input id="email" className="input" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        <label className="label" htmlFor="company">{t('会社・チームの名前')}</label>
        <input id="company" className="input" autoComplete="organization" required maxLength={120} value={form.company} onChange={set('company')} />
        <label className="label" htmlFor="role">{t('役割（任意）')}</label>
        <input id="role" className="input" autoComplete="organization-title" maxLength={120} placeholder={t('例: 診断の担当、セキュリティの責任者')} value={form.role} onChange={set('role')} />
        <label className="label" htmlFor="useCase">{t('使いたいこと（任意）')}</label>
        <textarea id="useCase" className="textarea" maxLength={2000} placeholder={t('例: IoT 機器の診断の案件と所見を、チームで管理したい')} value={form.useCase} onChange={set('useCase')} />
        {error && <div className="error">{error}</div>}
        <button className="btn btn-primary" disabled={busy}>{busy ? t('送っています…') : t('申し込む')}</button>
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
