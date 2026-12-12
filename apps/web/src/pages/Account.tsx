import type { Lang } from '@bench/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../context';
import { getLang, setLang, t } from '../i18n';
import { Avatar, readIcon } from '../ui';

// 画像を選ぶ・外すの小さな部品。プロフィールとワークスペースの両方で使う
export const IconPicker = ({ preview, onPick, onRemove, busy }: { preview: React.ReactNode; onPick: (dataUrl: string) => Promise<void>; onRemove?: () => Promise<void>; busy?: boolean }) => {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      await onPick(await readIcon(file));
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : t('画像を変えられませんでした'));
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  return (
    <div className="icon-picker">
      {preview}
      <div>
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>{t('画像を選ぶ')}</button>
          {onRemove && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void onRemove()}>{t('外す')}</button>}
        </div>
        <p className="help" style={{ marginTop: 6 }}>{t('正方形に切り取って 128px に縮めます。PNG・JPEG・WebP・GIF')}</p>
        {error && <div className="error" style={{ marginTop: 6 }}>{error}</div>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(event) => void choose(event.target.files?.[0])} />
    </div>
  );
};

const LANGS: { value: Lang; label: string }[] = [{ value: 'ja', label: '日本語' }, { value: 'en', label: 'English' }];

export const AccountPage = () => {
  const { me } = useWorkspace();
  const queryClient = useQueryClient();
  const refresh = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['me'] }), queryClient.invalidateQueries({ predicate: (query) => query.queryKey.includes('members') })]);
  const [name, setName] = useState(me.user.name);
  const [nameMessage, setNameMessage] = useState<string | null>(null);
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [passwordMessage, setPasswordMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [langMessage, setLangMessage] = useState<string | null>(null);

  const saveName = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api('/me', { method: 'PATCH', body: { name } });
      await refresh();
      setNameMessage(t('保存しました'));
    } catch (caught) {
      setNameMessage(caught instanceof ApiError ? caught.message : t('保存できませんでした'));
    }
  };
  const setAvatar = async (avatar: string | null) => {
    setBusy(true);
    try {
      await api('/me', { method: 'PATCH', body: { avatar } });
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const changeLang = async (locale: Lang) => {
    if (locale === getLang()) return;
    setLangMessage(null);
    try {
      await api('/me', { method: 'PATCH', body: { locale } });
      setLang(locale);
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    } catch (caught) {
      setLangMessage(caught instanceof ApiError ? caught.message : t('保存できませんでした'));
    }
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (passwords.next !== passwords.confirm) return setPasswordMessage({ ok: false, text: t('新しいパスワードが一致しません') });
    try {
      await api('/me/password', { body: { current: passwords.current, next: passwords.next } });
      setPasswords({ current: '', next: '', confirm: '' });
      setPasswordMessage({ ok: true, text: t('変えました。ほかの端末のログインは切れています') });
    } catch (caught) {
      setPasswordMessage({ ok: false, text: caught instanceof ApiError ? caught.message : t('変えられませんでした') });
    }
  };

  return (
    <div className="page page-narrow">
      <div className="page-head"><h1 className="page-title">{t('アカウント')}</h1></div>
      <section className="settings-section">
        <h2>{t('プロフィール')}</h2>
        <p className="muted">{t('ほかのメンバーには、この名前とアイコンが見えます。')}</p>
        <div className="settings-row">
          <span className="settings-label">{t('アイコン')}</span>
          <IconPicker preview={<Avatar member={me.user} size={56} />} busy={busy} onPick={(dataUrl) => setAvatar(dataUrl)} onRemove={me.user.avatar ? () => setAvatar(null) : undefined} />
        </div>
        <form className="settings-row" onSubmit={saveName}>
          <label className="settings-label" htmlFor="account-name">{t('名前')}</label>
          <div className="row" style={{ gap: 8, flex: 1 }}>
            <input id="account-name" className="input" style={{ maxWidth: 320 }} maxLength={80} value={name} onChange={(event) => { setName(event.target.value); setNameMessage(null); }} />
            <button className="btn btn-primary" disabled={!name.trim() || name === me.user.name}>{t('保存')}</button>
            {nameMessage && <span className="muted" style={{ fontSize: 13 }}>{nameMessage}</span>}
          </div>
        </form>
        <div className="settings-row">
          <span className="settings-label">{t('メールアドレス')}</span>
          <span>{me.user.email}</span>
        </div>
      </section>

      <section className="settings-section">
        <h2>{t('言語')}</h2>
        <div className="settings-row">
          {/* 言語の名前は、それぞれの言語のまま出す */}
          <div className="segmented" role="group" aria-label={t('言語')}>
            {LANGS.map((item) => (
              <button key={item.value} type="button" lang={item.value} className={getLang() === item.value ? 'active' : ''} aria-pressed={getLang() === item.value} onClick={() => void changeLang(item.value)}>{item.label}</button>
            ))}
          </div>
          {langMessage && <span className="error" style={{ fontSize: 13 }}>{langMessage}</span>}
        </div>
      </section>

      <section className="settings-section">
        <h2>{t('パスワード')}</h2>
        <form onSubmit={changePassword} style={{ display: 'grid', gap: 10, maxWidth: 360 }}>
          <input className="input" type="password" autoComplete="current-password" placeholder={t('いまのパスワード')} required value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} />
          <input className="input" type="password" autoComplete="new-password" placeholder={t('新しいパスワード（10 文字以上）')} minLength={10} required value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} />
          <input className="input" type="password" autoComplete="new-password" placeholder={t('新しいパスワード（もう一度）')} minLength={10} required value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} />
          <div className="row" style={{ gap: 10 }}>
            <button className="btn btn-primary">{t('パスワードを変える')}</button>
            {passwordMessage && <span className={passwordMessage.ok ? 'muted' : 'error'} style={{ fontSize: 13 }}>{passwordMessage.text}</span>}
          </div>
        </form>
      </section>
    </div>
  );
};
