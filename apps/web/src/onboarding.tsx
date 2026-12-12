import { useQuery } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from './api';
import { t } from './i18n';
import { useWorkspace } from './context';
import { useRecords } from './pages/RecordList';

// 登録・招待の直後に出す、4 枚の案内
const SLIDES = [
  {
    image: '/reflex/scenes/hero-firmware-analysis.svg',
    title: 'Reflex Atlas へようこそ',
    body: 'ハードウェア診断の案件・対象機器・所見・作業を、ひとつの場所でつなげて管理します。最初に、使い方の流れを 4 枚で紹介します。',
  },
  {
    image: '/reflex/security/shield-lock.svg',
    title: '案件から始める',
    body: '依頼 1 件が「案件」です。案件に、診断する「対象機器」をつなぎます。左のメニューの「進行中の案件」から、いつでも進み具合を見られます。',
  },
  {
    image: '/reflex/security/bug.svg',
    title: '見つけたことは所見に、やることは作業に',
    body: '脆弱性や気づいたことは「所見」に深刻度を付けて残し、やることは「作業」に分けてボードで進めます。決まった流れは「自動化」に任せられます。',
  },
  {
    image: '/reflex/tools/laptop.svg',
    title: '手元の AI とつなぐ',
    body: '設定の「MCP」で鍵を作ると、Claude Code・Codex・Gemini CLI から「PRJ-1 の所見を作業に分けて」のように頼めます。AI はあなたの権限で動きます。',
  },
];

export const WelcomeTour = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [index, setIndex] = useState(0);
  if (searchParams.get('welcome') !== '1') return null;
  const close = () => setSearchParams({}, { replace: true });
  const slide = SLIDES[index]!;
  const last = index === SLIDES.length - 1;
  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && close()} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <div className="dialog tour" role="dialog" aria-label={t(slide.title)}>
        <button className="btn btn-ghost icon-btn tour-close" title={t('閉じる')} onClick={close}><X /></button>
        <div className="tour-art"><img key={slide.image} src={slide.image} alt="" /></div>
        <div className="tour-body">
          <div className="tour-step">{index + 1} / {SLIDES.length}</div>
          <h2>{t(slide.title)}</h2>
          <p>{t(slide.body)}</p>
        </div>
        <footer className="tour-foot">
          <div className="tour-dots">
            {SLIDES.map((item, dot) => <button key={item.title} className={dot === index ? 'on' : ''} aria-label={t('{n} 枚目', { n: dot + 1 })} onClick={() => setIndex(dot)} />)}
          </div>
          <div className="row" style={{ gap: 8 }}>
            {index > 0 && <button className="btn" onClick={() => setIndex(index - 1)}>{t('戻る')}</button>}
            {last ? <button className="btn btn-primary" autoFocus onClick={close}>{t('はじめる')}</button> : <button className="btn btn-primary" autoFocus onClick={() => setIndex(index + 1)}>{t('次へ')}</button>}
          </div>
        </footer>
      </div>
    </div>
  );
};

// ホームの上に出す「はじめの一歩」。終わったものに印が付き、全部終わるか閉じると消える
export const GettingStarted = () => {
  const { workspaceId, members, canEdit, path } = useWorkspace();
  const key = `atlas-getting-started:${workspaceId}`;
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(key) === 'dismissed');
  const projects = useRecords('project');
  const targets = useRecords('target');
  const findings = useRecords('finding');
  const tasks = useRecords('task');
  const tokens = useQuery({ queryKey: [workspaceId, 'mcp-tokens'], queryFn: () => api<unknown[]>(`/w/${workspaceId}/mcp-tokens`) });
  const has = (query: { data?: { records: unknown[] } }) => (query.data?.records.length ?? 0) > 0;
  const steps = [
    { label: t('案件を作る'), hint: t('依頼 1 件を案件にする'), done: has(projects), to: '/o/project?new=1' },
    { label: t('対象機器を足す'), hint: t('診断する機器を登録する'), done: has(targets), to: '/o/target?new=1' },
    { label: t('所見を残す'), hint: t('見つけたことに深刻度を付ける'), done: has(findings), to: '/o/finding?new=1' },
    { label: t('作業に分ける'), hint: t('やることをボードで進める'), done: has(tasks), to: '/o/task?new=1' },
    { label: t('メンバーを招く'), hint: t('招待のリンクを渡す'), done: members.length > 1, to: '/settings?tab=members' },
    { label: t('手元の AI とつなぐ'), hint: t('MCP の鍵を作る'), done: (tokens.data?.length ?? 0) > 0, to: '/settings?tab=mcp' },
  ];
  const loading = [projects, targets, findings, tasks, tokens].some((query) => query.isLoading);
  const doneCount = steps.filter((step) => step.done).length;
  if (!canEdit || dismissed || loading || doneCount === steps.length) return null;
  const close = () => {
    localStorage.setItem(key, 'dismissed');
    setDismissed(true);
  };
  return (
    <section className="gs">
      <div className="gs-head">
        <div>
          <h2>{t('はじめの一歩')}</h2>
          <p className="muted">{t('{done} / {total} 完了', { done: doneCount, total: steps.length })}</p>
        </div>
        <button className="btn btn-ghost icon-btn" title={t('閉じる')} onClick={close}><X /></button>
      </div>
      <div className="gs-track"><span style={{ width: `${(doneCount / steps.length) * 100}%` }} /></div>
      <ol className="gs-list">
        {steps.map((step) => (
          <li key={step.label} className={step.done ? 'done' : ''}>
            <Link to={path(step.to)}>
              <span className="gs-check">{step.done && <Check />}</span>
              <span className="gs-text"><span className="gs-label">{step.label}</span><span className="gs-hint">{step.hint}</span></span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
};
