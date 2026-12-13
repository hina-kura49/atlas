import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api';
import { fullDate } from '../ui';

// 運営の画面（Reflex の中の人だけ）。先行利用の申し込みを見て、承認すると登録のリンクを出す。
// メールは自動では送らず、ここで出した文を運営のアドレスから送る
type AccessRequest = {
  id: string; name: string; email: string; company: string; role: string; useCase: string; lang: 'ja' | 'en';
  status: 'pending' | 'approved' | 'rejected'; usedAt: string | null; decidedAt: string | null; createdAt: string; codeExpiresAt: string | null;
};
type Approved = { name: string; email: string; lang: 'ja' | 'en'; url: string; expiresInDays: number };

const STATUS: Record<AccessRequest['status'], { label: string; tone: string }> = {
  pending: { label: '待ち', tone: 'warning' },
  approved: { label: '承認済み', tone: 'info' },
  rejected: { label: '断った', tone: 'neutral' },
};

const messageOf = (approved: Approved): { subject: string; body: string } =>
  approved.lang === 'en'
    ? {
        subject: 'Your Reflex Atlas early access',
        body: `Hi ${approved.name},\n\nThank you for applying for early access to Reflex Atlas. You can create your workspace from the link below (valid for ${approved.expiresInDays} days, single use):\n\n${approved.url}\n\nIf you have any questions or feedback, just reply to this email.\n\nReflex Hardware Security`,
      }
    : {
        subject: 'Reflex Atlas 先行利用のご案内',
        body: `${approved.name} 様\n\nReflex Atlas の先行利用にお申し込みいただき、ありがとうございます。\n下のリンクから、ワークスペースを作ってお使いいただけます（${approved.expiresInDays} 日間・1 回だけ有効です）。\n\n${approved.url}\n\nご不明な点やご意見があれば、このメールにそのまま返信してください。\n\nReflex Hardware Security`,
      };

export const OpsPage = () => {
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['ops-access'], queryFn: () => api<{ items: AccessRequest[] }>('/ops/access-requests'), retry: false });
  const [approved, setApproved] = useState<Approved | null>(null);
  const approve = useMutation({
    mutationFn: (id: string) => api<Approved>(`/ops/access-requests/${id}/approve`, { method: 'POST' }),
    onSuccess: (result) => { setApproved(result); void queryClient.invalidateQueries({ queryKey: ['ops-access'] }); },
  });
  const reject = useMutation({
    mutationFn: (id: string) => api(`/ops/access-requests/${id}/reject`, { method: 'POST' }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['ops-access'] }),
  });
  const message = approved ? messageOf(approved) : null;
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-title">先行利用の申し込み</div>
        <div className="actions"><Link to="/" className="btn">Atlas に戻る</Link></div>
      </div>
      {list.isError && <p className="error">この画面は運営の人だけが開けます。</p>}
      {approved && message && (
        <div className="ops-approved">
          <strong>{approved.name}（{approved.email}）を承認しました。</strong>
          <p className="muted">下の文を {approved.email} へ送ってください。リンクは今だけ表示されます（もう一度「承認」を押すと、新しいリンクに変わります）。</p>
          <div className="ops-message">
            <div><span className="muted">件名:</span> {message.subject}</div>
            <pre>{message.body}</pre>
          </div>
          <div className="ops-actions">
            <button className="btn" onClick={() => void navigator.clipboard.writeText(message.subject)}><Copy /> 件名を写す</button>
            <button className="btn btn-primary" onClick={() => void navigator.clipboard.writeText(message.body)}><Copy /> 本文を写す</button>
            <button className="btn btn-ghost" onClick={() => setApproved(null)}>閉じる</button>
          </div>
        </div>
      )}
      {list.data && list.data.items.length === 0 && <p className="muted">まだ申し込みはありません。</p>}
      {list.data && list.data.items.length > 0 && (
        <div className="table-wrap">
          <table className="table ops-table">
            <thead><tr><th>日時</th><th>状態</th><th>名前</th><th>会社・チーム</th><th>役割</th><th>使いたいこと</th><th>言語</th><th /></tr></thead>
            <tbody>
              {list.data.items.map((item) => (
                <tr key={item.id}>
                  <td>{fullDate(item.createdAt)}</td>
                  <td><span className={`badge ${item.usedAt ? 'success' : STATUS[item.status].tone}`}>{item.usedAt ? '登録済み' : STATUS[item.status].label}</span></td>
                  <td title={item.email}>{item.name}<div className="muted small">{item.email}</div></td>
                  <td>{item.company}</td>
                  <td>{item.role}</td>
                  <td className="ops-usecase" title={item.useCase}>{item.useCase}</td>
                  <td>{item.lang}</td>
                  <td className="ops-row-actions">
                    {!item.usedAt && (
                      <>
                        <button className="btn btn-primary" disabled={approve.isPending} onClick={() => approve.mutate(item.id)}>{item.status === 'approved' ? 'リンクを作り直す' : '承認'}</button>
                        {item.status !== 'rejected' && <button className="btn btn-ghost" disabled={reject.isPending} onClick={() => reject.mutate(item.id)}>断る</button>}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
