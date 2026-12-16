import { useQuery } from '@tanstack/react-query';
import type { RecordRow } from './api';
import { api, type RecordList } from './api';
import { useWorkspace } from './context';
import { t } from './i18n';

// 案件ごとの進み具合（Linear のプロジェクトのように）。作業の完了の割合と、対応中の所見の数
export type Progress = { done: number; total: number; openFindings: number; urgentFindings: number };
const OPEN_FINDING = ['triage', 'confirmed', 'reported'];

export const useProjectProgress = () => {
  const { workspaceId } = useWorkspace();
  const tasks = useQuery({ queryKey: [workspaceId, 'records', 'task', 'progress'], queryFn: () => api<RecordList>(`/w/${workspaceId}/records/task?limit=2000`) });
  const findings = useQuery({ queryKey: [workspaceId, 'records', 'finding', 'progress'], queryFn: () => api<RecordList>(`/w/${workspaceId}/records/finding?limit=2000`) });
  const map = new Map<string, Progress>();
  const entry = (id: string) => {
    if (!map.has(id)) map.set(id, { done: 0, total: 0, openFindings: 0, urgentFindings: 0 });
    return map.get(id)!;
  };
  for (const task of tasks.data?.records ?? []) {
    const project = task.data.project;
    if (typeof project !== 'string') continue;
    const item = entry(project);
    item.total += 1;
    if (task.data.status === 'done') item.done += 1;
  }
  for (const finding of findings.data?.records ?? []) {
    const project = finding.data.project;
    if (typeof project !== 'string' || !OPEN_FINDING.includes(String(finding.data.status))) continue;
    const item = entry(project);
    item.openFindings += 1;
    if (finding.data.severity === 'critical' || finding.data.severity === 'high') item.urgentFindings += 1;
  }
  return (id: string): Progress => map.get(id) ?? { done: 0, total: 0, openFindings: 0, urgentFindings: 0 };
};

export const ratio = (progress: Progress) => (progress.total ? progress.done / progress.total : 0);

// 小さな進み具合の輪（左のメニューと表で使う）
export const ProgressRing = ({ progress, size = 14 }: { progress: Progress; size?: number }) => {
  const r = 5.5;
  const length = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" style={{ flex: 'none' }} aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="#e3e3e8" strokeWidth="2" />
      <circle cx="7" cy="7" r={r} fill="none" stroke="var(--brand)" strokeWidth="2" strokeDasharray={`${length * ratio(progress)} ${length}`} transform="rotate(-90 7 7)" strokeLinecap="round" />
    </svg>
  );
};

export const ProgressCell = ({ progress }: { progress: Progress }) => (
  <span className="progress-cell">
    <ProgressRing progress={progress} />
    <span className="tabular">{Math.round(ratio(progress) * 100)}%</span>
    <span className="subdued tabular">{progress.done}/{progress.total}</span>
  </span>
);

// 案件の詳細の上に出す進み具合（Linear のプロジェクトの概要のように）
export const ProjectSummary = ({ project }: { project: RecordRow }) => {
  const progress = useProjectProgress()(project.id);
  const percent = Math.round(ratio(progress) * 100);
  const start = typeof project.data.startDate === 'string' ? project.data.startDate : null;
  const end = typeof project.data.endDate === 'string' ? project.data.endDate : null;
  // 完了した案件は期限を過ぎても知らせない
  const left = end && project.data.status !== 'done' ? Math.ceil((new Date(`${end}T00:00:00`).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <div className="project-summary">
      <div className="project-summary-bar">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="subdued">{t('作業の進み具合')}</span>
          <span className="tabular"><b>{percent}%</b> <span className="subdued">{t('{done}/{total} 完了', { done: progress.done, total: progress.total })}</span></span>
        </div>
        <div className="progress-track"><span style={{ width: `${percent}%` }} /></div>
      </div>
      <div className="project-summary-stat"><span className="subdued">{t('対応中の所見')}</span><b className="tabular">{progress.openFindings}</b></div>
      <div className="project-summary-stat"><span className="subdued">{t('Critical・High')}</span><b className="tabular">{progress.urgentFindings}</b></div>
      <div className="project-summary-stat">
        <span className="subdued">{t('期間')}</span>
        <b className="tabular">{start ?? '—'} 〜 {end ?? '—'}</b>
        {left !== null && <span className={`subdued ${left < 0 ? 'overdue' : ''}`}>{left < 0 ? t('{days} 日過ぎた', { days: -left }) : t('あと {days} 日', { days: left })}</span>}
      </div>
    </div>
  );
};
