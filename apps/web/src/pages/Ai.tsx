import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api';
import { useWorkspace } from '../context';
import { fullDate } from '../ui';

type Runner = { id: string; name: string; providers: string[]; lastSeenAt: string | null; ownerUserId: string; ownerName: string };
type Job = { id: string; recordId: string | null; recordObjectKey: string | null; provider: string; usedProvider: string | null; status: string; origin: string; error: string | null; requestedByName: string; runnerName: string | null; createdAt: string };

const online = (runner: Runner) => runner.lastSeenAt !== null && Date.now() - new Date(runner.lastSeenAt).getTime() < 60_000;

export const AiPage = () => {
  const { workspaceId, me, canEdit, isAdmin, objects, path } = useWorkspace();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const runners = useQuery({ queryKey: [workspaceId, 'runners'], queryFn: () => api<Runner[]>(`/w/${workspaceId}/runners`), refetchInterval: 10_000 });
  const jobs = useQuery({ queryKey: [workspaceId, 'ai-jobs'], queryFn: () => api<Job[]>(`/w/${workspaceId}/ai-jobs`), refetchInterval: 5_000 });
  const create = useMutation({
    mutationFn: () => api<{ token: string }>(`/w/${workspaceId}/runners`, { body: { name } }),
    onSuccess: (result) => {
      setToken(result.token);
      setName('');
      void queryClient.invalidateQueries({ queryKey: [workspaceId, 'runners'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/w/${workspaceId}/runners/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId, 'runners'] }),
  });
  const recordLink = (job: Job) =>
    job.recordId && job.recordObjectKey ? (
      <Link to={path(`/o/${job.recordObjectKey}/${job.recordId}`)} style={{ color: 'var(--accent)' }}>
        {objects.find((object) => object.key === job.recordObjectKey)?.labelSingular ?? '記録'}を開く
      </Link>
    ) : null;

  return (
    <>
      <div className="topbar">
        <h1><Bot size={15} /> AI ランナー</h1>
      </div>
      <div className="content">
        <div className="page">
          <div className="welcome">
            <img src="/reflex/scenes/hero-ai-device-test.svg" alt="" style={{ width: 180 }} />
            <div>
              <h2>AI は、あなたの Mac で、あなたのサブスクで動きます</h2>
              <div className="muted">
                Reflex Bench のサーバーは AI を呼びません。依頼は「あなたの依頼」として並び、あなたの Mac で動くランナーが、あなたがログインした Claude Code・Codex・Gemini CLI で処理します。
                他の人の依頼は処理しません。CLI は道具（コマンド実行・ファイル操作・Web）を使えない形で、空の一時フォルダで動きます。
              </div>
            </div>
          </div>

          <div className="card-block">
            <header><h2>ランナー</h2></header>
            <table className="table">
              <thead><tr><th>名前</th><th>持ち主</th><th>使える CLI</th><th>状態</th><th /></tr></thead>
              <tbody>
                {runners.data?.map((runner) => (
                  <tr key={runner.id}>
                    <td>{runner.name}</td>
                    <td>{runner.ownerName}</td>
                    <td className="mono">{runner.providers.join(', ') || '—'}</td>
                    <td>
                      <span className={`status-pill ${online(runner) ? 'succeeded' : ''}`}>{online(runner) ? '動いている' : runner.lastSeenAt ? `最後 ${fullDate(runner.lastSeenAt)}` : 'まだ接続なし'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {(isAdmin || runner.ownerUserId === me.user.id) && (
                        <button className="btn btn-ghost icon-btn" onClick={() => window.confirm('このランナーを外しますか？') && remove.mutate(runner.id)}><Trash2 /></button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {canEdit && (
              <div className="body">
                {token ? (
                  <div className="stack">
                    <p style={{ margin: 0 }}>ランナーのトークンです。この画面を閉じると二度と見られません。Mac のターミナルで次を動かしてください。</p>
                    <div className="code-block">{`git clone <このリポジトリ> && cd reflex-bench && pnpm install\nBENCH_SERVER=${location.origin} \\\nBENCH_RUNNER_TOKEN=${token} \\\npnpm runner`}</div>
                    <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setToken(null)}>控えました</button>
                  </div>
                ) : (
                  <form className="row" onSubmit={(event) => { event.preventDefault(); create.mutate(); }}>
                    <input className="input" style={{ maxWidth: 280 }} placeholder="例: 自分の MacBook" value={name} onChange={(event) => setName(event.target.value)} />
                    <button className="btn btn-primary" disabled={!name.trim()}><Plus /> 自分のランナーを登録</button>
                  </form>
                )}
              </div>
            )}
          </div>

          <div className="card-block">
            <header><h2>最近の依頼</h2></header>
            <table className="table">
              <thead><tr><th>いつ</th><th>依頼した人</th><th>きっかけ</th><th>CLI</th><th>状態</th><th>記録</th></tr></thead>
              <tbody>
                {jobs.data?.map((job) => (
                  <tr key={job.id}>
                    <td className="muted">{fullDate(job.createdAt)}</td>
                    <td>{job.requestedByName}</td>
                    <td>{job.origin === 'automation' ? '自動化' : job.origin === 'api' ? 'API' : '手動'}</td>
                    <td className="mono">{job.usedProvider ?? job.provider}</td>
                    <td>
                      <span className={`status-pill ${job.status}`} title={job.error ?? undefined}>{job.status}</span>
                    </td>
                    <td>{recordLink(job) ?? <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {jobs.data?.length === 0 && <div className="body muted">まだ依頼はありません。記録の画面の「AI に頼む」から依頼できます。</div>}
          </div>
          <p className="faint" style={{ fontSize: 12 }}>
            各社の CLI の利用規約に沿って使ってください。<Link to={path('/settings')}>設定</Link>の API トークンを使うと、外のスクリプトからも依頼を入れられます。
          </p>
        </div>
      </div>
    </>
  );
};
