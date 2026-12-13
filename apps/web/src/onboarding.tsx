import { tourProgress, withoutSample, type SampleIds, type TourStep } from '@bench/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Play, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { api } from './api';
import { t } from './i18n';
import { useWorkspace } from './context';
import { useRecords } from './pages/RecordList';

// ---------- チュートリアルの進み具合（この端末に、ワークスペースと人ごとに置く） ----------

type TourStatus = 'active' | 'paused' | 'finished' | 'dismissed';
type TourState = { status: TourStatus; startedAt: string; openedProject: boolean };

const TOUR_EVENT = 'atlas-tour';
const tourKey = (workspaceId: string, userId: string) => `atlas-tour:${workspaceId}:${userId}`;
const readTour = (key: string): TourState | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as TourState | null;
  } catch {
    return null;
  }
};

const useTour = () => {
  const { workspaceId, me } = useWorkspace();
  const key = tourKey(workspaceId, me.user.id);
  const raw = useSyncExternalStore(
    (onChange) => {
      window.addEventListener(TOUR_EVENT, onChange);
      window.addEventListener('storage', onChange);
      return () => {
        window.removeEventListener(TOUR_EVENT, onChange);
        window.removeEventListener('storage', onChange);
      };
    },
    () => localStorage.getItem(key),
  );
  const state = raw ? readTour(key) : null;
  const set = useCallback((next: TourState | null) => {
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    window.dispatchEvent(new Event(TOUR_EVENT));
  }, [key]);
  return { state, set };
};

export const useSample = () => {
  const { workspaceId } = useWorkspace();
  return useQuery({ queryKey: [workspaceId, 'sample'], queryFn: () => api<{ sample: SampleIds | null }>(`/w/${workspaceId}/sample`) });
};

/** 見本の案件を作って（あれば作らずに）チュートリアルを始める・再開する */
const useStartTour = () => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  const sample = useSample();
  const tour = useTour();
  return useMutation({
    mutationFn: async () => {
      if (!sample.data?.sample) await api(`/w/${workspaceId}/sample`, { method: 'POST' });
      tour.set({ status: 'active', startedAt: tour.state?.startedAt ?? new Date().toISOString(), openedProject: tour.state?.openedProject ?? false });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: [workspaceId] }),
  });
};

const useRemoveSample = () => {
  const { workspaceId } = useWorkspace();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api(`/w/${workspaceId}/sample`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [workspaceId] }),
  });
};

// ---------- 登録・招待の直後: 見本で試すかを聞く ----------

export const WelcomeTour = () => {
  const { canEdit } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();
  const start = useStartTour();
  const tour = useTour();
  if (searchParams.get('welcome') !== '1' || !canEdit) return null;
  const close = () => setSearchParams({}, { replace: true });
  const later = () => {
    if (!tour.state) tour.set({ status: 'paused', startedAt: new Date().toISOString(), openedProject: false });
    close();
  };
  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && later()} onKeyDown={(event) => event.key === 'Escape' && later()}>
      <div className="dialog tour" role="dialog" aria-label={t('Reflex Atlas へようこそ')}>
        <button className="btn btn-ghost icon-btn tour-close" title={t('閉じる')} onClick={later}><X /></button>
        <div className="tour-art"><img src="/reflex/scenes/hero-firmware-analysis.svg" alt="" /></div>
        <div className="tour-body">
          <h2>{t('Reflex Atlas へようこそ')}</h2>
          <p>{t('見本の案件を 1 つ用意して、実際に 4 つの操作を試します。2 分ほどで終わります。見本はあとでまとめて消せます。')}</p>
          <ol className="tour-plan">
            <li>{t('見本の案件を開く')}</li>
            <li>{t('所見に深刻度を付ける')}</li>
            <li>{t('所見を 1 件足す')}</li>
            <li>{t('作業をボードで動かす')}</li>
          </ol>
        </div>
        <footer className="tour-foot">
          <button className="btn" onClick={later}>{t('あとで')}</button>
          <button className="btn btn-primary" autoFocus disabled={start.isPending} onClick={() => start.mutate(undefined, { onSuccess: close })}>
            <Play /> {t('見本で試す')}
          </button>
        </footer>
      </div>
    </div>
  );
};

// ---------- 画面の中の案内: やってほしい場所を光らせ、実際にやったら次へ ----------

const STEP_TEXT: Record<TourStep, { title: string; body: string }> = {
  openProject: { title: '見本の案件を開く', body: '左の「進行中の案件」にある見本の案件を押してください。' },
  setSeverity: { title: '所見に深刻度を付ける', body: '案件の中の見本の所見を開き、右の「深刻度」を押して選んでください。' },
  addFinding: { title: '所見を 1 件足す', body: '左の「所見」を開き、右上の ＋ で所見を作ってください。題名を 1 行書くだけで大丈夫です。' },
  moveTask: { title: '作業をボードで動かす', body: '見本の案件の「作業」タブで、「未着手」の作業を「進行中」の列へドラッグしてください。' },
};

/** 今の手で光らせる場所（画面にあるものの中から、近い順に選ぶ） */
const targetSelectors = (step: TourStep, sample: SampleIds, pathname: string, hasDialog: boolean): string[] => {
  const projectLink = `a.nav-item[href$="/o/project/${sample.project}"]`;
  const onProject = pathname.endsWith(`/o/project/${sample.project}`);
  switch (step) {
    case 'openProject':
      return [`[data-record-id="${sample.project}"]`, projectLink];
    case 'setSeverity':
      if (pathname.endsWith(`/o/finding/${sample.finding}`)) return ['[data-field="severity"]'];
      return [`[data-record-id="${sample.finding}"]`, projectLink];
    case 'addFinding':
      if (hasDialog) return [];
      if (/\/o\/finding$/.test(pathname)) return ['.top-plus'];
      return ['a.nav-item[href$="/o/finding"]'];
    case 'moveTask':
      if (!onProject) return [projectLink];
      return document.querySelector('[data-tab="tasks"].active') ? [`[data-record-id="${sample.tasks[0]}"]`] : ['[data-tab="tasks"]'];
  }
};

const findTarget = (selectors: string[]): Element | null => {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element && element.getClientRects().length > 0) return element;
  }
  return null;
};

type Box = { top: number; left: number; width: number; height: number };

export const TourGuide = () => {
  const { canEdit, me } = useWorkspace();
  const { pathname } = useLocation();
  const tour = useTour();
  const sample = useSample();
  const findings = useRecords('finding');
  const tasks = useRecords('task');
  const remove = useRemoveSample();
  const [box, setBox] = useState<Box | null>(null);
  const ids = sample.data?.sample ?? null;
  const active = canEdit && tour.state?.status === 'active' && ids !== null;

  // 見本の案件の画面を開いたら、1 手目は済み
  useEffect(() => {
    if (active && ids && tour.state && !tour.state.openedProject && pathname.endsWith(`/o/project/${ids.project}`)) tour.set({ ...tour.state, openedProject: true });
  }, [active, ids, pathname, tour]);

  const sampleFinding = findings.data?.records.find((record) => record.id === ids?.finding);
  const sampleTask = tasks.data?.records.find((record) => record.id === ids?.tasks[0]);
  const startedAt = tour.state?.startedAt ?? '';
  const progress = tourProgress({
    openedProject: tour.state?.openedProject ?? false,
    severitySet: Boolean(sampleFinding?.data.severity),
    ownFindings: withoutSample(findings.data?.records ?? [], ids).filter((record) => record.createdAt >= startedAt).length,
    taskMoved: Boolean(sampleTask && sampleTask.data.status !== 'todo'),
  });
  const step = progress.current === 'finished' ? null : progress.current;

  // 光らせる場所を追いかける（画面が切り替わったり、ずれたりするので少しずつ見直す）
  useLayoutEffect(() => {
    if (!active || !step || !ids) {
      setBox(null);
      return;
    }
    let scrolled = false;
    const update = () => {
      const element = findTarget(targetSelectors(step, ids, pathname, Boolean(document.querySelector('.overlay .dialog'))));
      if (!element) return setBox(null);
      const rect = element.getBoundingClientRect();
      if (!scrolled && (rect.top < 0 || rect.bottom > window.innerHeight)) {
        scrolled = true;
        element.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      setBox((current) => (current && current.top === rect.top && current.left === rect.left && current.width === rect.width && current.height === rect.height ? current : { top: rect.top, left: rect.left, width: rect.width, height: rect.height }));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [active, step, ids, pathname]);

  if (!active || !ids || findings.isLoading || tasks.isLoading) return null;
  const pause = () => tour.set({ ...tour.state!, status: 'paused' });
  const end = () => tour.set({ ...tour.state!, status: 'dismissed' });

  if (!step) {
    return (
      <div className="tour-bubble tour-done" role="dialog" aria-label={t('4 つの操作ができました')}>
        <div className="tour-bubble-step"><Check size={14} /> {t('{done} / {total} 完了', { done: 4, total: 4 })}</div>
        <h3>{t('4 つの操作ができました')}</h3>
        <p>{t('{name} さん、これで基本の流れはひととおりです。見本の案件は消しても、残して触り続けてもかまいません。', { name: me.user.name })}</p>
        <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn" onClick={() => tour.set({ ...tour.state!, status: 'finished' })}>{t('見本を残す')}</button>
          <button className="btn btn-primary" disabled={remove.isPending} onClick={() => { tour.set({ ...tour.state!, status: 'finished' }); remove.mutate(); }}>{t('見本を消す')}</button>
        </div>
      </div>
    );
  }

  const text = STEP_TEXT[step];
  // 吹き出しは光らせた場所の横か下に置き、画面からはみ出さないようにする
  const bubbleWidth = 320;
  const bubbleStyle: React.CSSProperties = {};
  if (box) {
    if (box.left + box.width < 300) {
      bubbleStyle.left = box.left + box.width + 16;
      bubbleStyle.top = Math.max(12, Math.min(box.top - 8, window.innerHeight - 230));
    } else {
      bubbleStyle.left = Math.max(12, Math.min(box.left, window.innerWidth - bubbleWidth - 12));
      bubbleStyle.top = box.top + box.height + 14 + 220 < window.innerHeight ? box.top + box.height + 14 : Math.max(12, box.top - 230);
    }
  }
  return (
    <>
      {box && <div className="tour-spot" style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} aria-hidden="true" />}
      <div className={`tour-bubble ${box ? '' : 'docked'}`} style={bubbleStyle} role="dialog" aria-label={t(text.title)}>
        <div className="tour-bubble-step">{t('チュートリアル {n} / {total}', { n: progress.doneCount + 1, total: 4 })}</div>
        <h3>{t(text.title)}</h3>
        <p>{t(text.body)}</p>
        <div className="tour-bubble-dots">{(['openProject', 'setSeverity', 'addFinding', 'moveTask'] as const).map((key) => <span key={key} className={progress.done[key] ? 'on' : key === step ? 'now' : ''} />)}</div>
        <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
          <button className="btn btn-ghost" onClick={end}>{t('終える')}</button>
          <button className="btn" onClick={pause}>{t('あとで')}</button>
        </div>
      </div>
    </>
  );
};

// ---------- ホームの上に出す「はじめの一歩」。終わったものに印が付き、全部終わるか閉じると消える ----------

export const GettingStarted = () => {
  const { workspaceId, members, canEdit, path } = useWorkspace();
  const key = `atlas-getting-started:${workspaceId}`;
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(key) === 'dismissed');
  const sample = useSample();
  const tour = useTour();
  const start = useStartTour();
  const remove = useRemoveSample();
  const projects = useRecords('project');
  const targets = useRecords('target');
  const findings = useRecords('finding');
  const tasks = useRecords('task');
  const tokens = useQuery({ queryKey: [workspaceId, 'mcp-tokens'], queryFn: () => api<unknown[]>(`/w/${workspaceId}/mcp-tokens`) });
  const ids = sample.data?.sample ?? null;
  // 見本の記録は数えない（見本を作っただけで済んだことにしない）
  const has = (query: { data?: { records: { id: string }[] } }) => withoutSample(query.data?.records ?? [], ids).length > 0;
  const tourDone = tour.state?.status === 'finished';
  const tourRunning = tour.state?.status === 'active' && ids !== null;
  const steps = [
    { label: t('案件を作る'), hint: t('依頼 1 件を案件にする'), done: has(projects), to: '/o/project?new=1' },
    { label: t('対象機器を足す'), hint: t('診断する機器を登録する'), done: has(targets), to: '/o/target?new=1' },
    { label: t('所見を残す'), hint: t('見つけたことに深刻度を付ける'), done: has(findings), to: '/o/finding?new=1' },
    { label: t('作業に分ける'), hint: t('やることをボードで進める'), done: has(tasks), to: '/o/task?new=1' },
    { label: t('メンバーを招く'), hint: t('招待のリンクを渡す'), done: members.length > 1, to: '/settings?tab=members' },
    { label: t('手元の AI とつなぐ'), hint: t('MCP の鍵を作る'), done: (tokens.data?.length ?? 0) > 0, to: '/settings?tab=mcp' },
  ];
  const loading = [sample, projects, targets, findings, tasks, tokens].some((query) => query.isLoading);
  const total = steps.length + 1;
  const doneCount = steps.filter((step) => step.done).length + (tourDone ? 1 : 0);
  if (!canEdit || dismissed || loading || (doneCount === total && !ids)) return null;
  const close = () => {
    localStorage.setItem(key, 'dismissed');
    setDismissed(true);
  };
  return (
    <section className="gs">
      <div className="gs-head">
        <div>
          <h2>{t('はじめの一歩')}</h2>
          <p className="muted">{t('{done} / {total} 完了', { done: doneCount, total })}</p>
        </div>
        <div className="row" style={{ gap: 4 }}>
          {ids && !tourRunning && <button className="btn btn-ghost" disabled={remove.isPending} onClick={() => remove.mutate()}>{t('見本を消す')}</button>}
          <button className="btn btn-ghost icon-btn" title={t('閉じる')} onClick={close}><X /></button>
        </div>
      </div>
      <div className="gs-track"><span style={{ width: `${(doneCount / total) * 100}%` }} /></div>
      <ol className="gs-list">
        <li className={`gs-tour ${tourDone ? 'done' : ''}`}>
          <button type="button" disabled={start.isPending || tourRunning} onClick={() => start.mutate()}>
            <span className="gs-check">{tourDone ? <Check /> : <Play />}</span>
            <span className="gs-text">
              <span className="gs-label">{tourDone ? t('見本で使い方を試した') : tourRunning ? t('チュートリアル中') : tour.state ? t('チュートリアルを再開する') : t('見本で使い方を試す')}</span>
              <span className="gs-hint">{t('見本の案件で 4 つの操作をする（2 分）')}</span>
            </span>
          </button>
        </li>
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
