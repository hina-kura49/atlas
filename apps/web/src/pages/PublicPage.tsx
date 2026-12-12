import { REPORT_STATUS_OPTIONS, SEVERITY_OPTIONS, type PublicPage, type PublicReport } from '@bench/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../api';
import { Badge, Empty, Md, optionOf } from '../ui';

// ログインなしで見られる公開ページ。サーバーが選んだ項目だけを出す
const Row = ({ report }: { report: PublicReport }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <tr className={report.disclosed ? 'clickable' : ''} onClick={() => report.disclosed && setOpen(!open)}>
        <td className="id">{report.identifier}</td>
        <td className="primary" style={{ whiteSpace: 'normal' }}>
          {report.product ?? '—'}
          {report.disclosed && report.title && <div className="muted" style={{ fontWeight: 400 }}>{report.title}</div>}
        </td>
        <td>{!report.disclosed ? <span className="badge neutral">非公開</span> : optionOf(SEVERITY_OPTIONS, report.severity) ? <Badge option={optionOf(SEVERITY_OPTIONS, report.severity)} /> : '—'}</td>
        <td><Badge option={optionOf(REPORT_STATUS_OPTIONS, report.status)} /></td>
        <td className="mono">{report.cve ?? '—'}</td>
        <td className="subdued" style={{ textAlign: 'right' }}>{report.reportedAt ?? '—'}</td>
      </tr>
      {open && (
        <tr>
          <td />
          <td colSpan={5} style={{ whiteSpace: 'normal', padding: '12px 12px 16px 0', height: 'auto' }}>
            {report.summary && <div className="markdown"><Md>{report.summary}</Md></div>}
            <div className="row" style={{ marginTop: 8, gap: 16 }}>
              {report.vendor && <span className="muted">報告先: {report.vendor}</span>}
              {report.fixedIn && <span className="muted">修正した版: {report.fixedIn}</span>}
              {report.advisory && <a className="link" href={report.advisory} target="_blank" rel="noreferrer noopener">アドバイザリ</a>}
            </div>
          </td>
        </tr>
      )}
    </>
  );
};

export const PublicReportsPage = () => {
  const { slug = '' } = useParams();
  const [tab, setTab] = useState<'reports' | 'policy'>('reports');
  const page = useQuery({ queryKey: ['public', slug], queryFn: () => api<PublicPage>(`/public/${encodeURIComponent(slug)}`), retry: false });
  if (page.isError) return <div className="public"><Empty image="/reflex/security/scan.svg" title="ページが見つかりません" /></div>;
  if (!page.data) return null;
  const { title, policy, reports } = page.data;
  const published = reports.filter((report) => report.status === 'published').length;
  return (
    <div className="public">
      <div className="top-banner">
        <div className="top-banner-left">{title}</div>
        <div className="top-banner-center">見つけて作り手に報告した脆弱性の一覧です。修正や公開の前のものは、中身を伏せています。</div>
      </div>
      <div className="page" style={{ margin: '0 auto' }}>
        <h1 className="page-title" style={{ margin: '28px 0 8px' }}>{title}</h1>
        <p className="muted" style={{ marginBottom: 20 }}>報告 {reports.length} 件・公開済み {published} 件</p>
        <div className="tabs">
          <button className={`tab ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}>報告</button>
          {policy.trim() && <button className={`tab ${tab === 'policy' ? 'active' : ''}`} onClick={() => setTab('policy')}>開示の方針</button>}
        </div>
        {tab === 'reports' ? (
          reports.length === 0 ? (
            <Empty image="/reflex/security/certificate.svg" title="公開している報告はまだありません" />
          ) : (
            <table className="table">
              <thead><tr><th>ID</th><th>製品</th><th>深刻度</th><th>状態</th><th>CVE</th><th style={{ textAlign: 'right' }}>報告した日</th></tr></thead>
              <tbody>{reports.map((report) => <Row key={report.identifier} report={report} />)}</tbody>
            </table>
          )
        ) : (
          <div className="markdown" style={{ maxWidth: 720 }}><Md>{policy}</Md></div>
        )}
        <p className="help" style={{ marginTop: 32 }}>Reflex Bench で作成</p>
      </div>
    </div>
  );
};
