import { GettingStarted, WelcomeTour } from '../onboarding';
import { SEVERITY_OPTIONS, type ObjectDefinition } from '@bench/shared';
import { ChevronDown, Info, Plus, Table2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { RecordRow, RelationTitle } from '../api';
import { BarList, Delta, formatNumber, Legend, LineChart, SERIES } from '../charts';
import { useObject, useWorkspace } from '../context';
import { useDashboard, type Dashboard, type Pair } from '../dashboard';
import { FieldDisplay } from '../fields';
import { Badge, deviceArt, Empty, identifierOf, optionOf, shortDate, titleOf } from '../ui';
import { useRecords } from './RecordList';
import { locale, t } from '../i18n';

const RANGES = [
  { days: 7, label: '過去 7 日' },
  { days: 28, label: '過去 4 週間' },
  { days: 90, label: '過去 3 か月' },
];
const OPEN_TASK = ['todo', 'inProgress', 'review'];
// 「12月12日」「Dec 12」の形。日付だけの文字列は UTC として読み、日がずれないようにする
const dayLabel = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year!, month! - 1, day!)));
};
const rangeLabel = (dates: string[]) => t('{start}〜{end}', { start: dayLabel(dates[0]!), end: dayLabel(dates[dates.length - 1]!) });
const countLabel = (value: number) => t('{count} 件@@stat', { count: formatNumber(value) });
const hourLabel = (hour: string) => `${hour}:00`;
const cumulative = (values: number[]) => values.reduce<number[]>((sums, value, index) => [...sums, (sums[index - 1] ?? 0) + value], []);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// 1 つの指標のカード（cve.reflex-hs.jp の「パフォーマンス」のカードの形）。表で見るに切り替えられる
const MetricCard = ({ title, hint, pair, data, compare, to, upIsGood = true }: { title: string; hint: string; pair: Pair; data: Dashboard; compare: boolean; to: string; upIsGood?: boolean }) => {
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [asTable, setAsTable] = useState(false);
  const current = sum(pair.current);
  const previous = sum(pair.previous);
  const series = [
    { name: t('今の期間（累計）'), values: cumulative(pair.current), color: SERIES.current },
    ...(compare ? [{ name: t('前の期間（累計）'), values: cumulative(pair.previous), color: SERIES.previous }] : []),
  ];
  return (
    <div className="dash-card">
      <div className="dash-card-head">
        <h3>{title} <span className="dash-hint" title={hint}><Info size={13} /></span></h3>
        <button className={`btn btn-ghost icon-btn ${asTable ? 'on' : ''}`} title={t('表で見る')} onClick={() => setAsTable(!asTable)}><Table2 /></button>
      </div>
      <div className="dash-value">{countLabel(current)} {compare && <Delta current={current} previous={previous} upIsGood={upIsGood} />}</div>
      {compare && <div className="dash-sub">{t('前の期間: {count} 件', { count: formatNumber(previous) })}</div>}
      <div className="dash-body">
        {current === 0 && previous === 0 ? (
          <div className="dash-empty"><span>{t('この期間の記録はありません')}</span></div>
        ) : asTable ? (
          <div className="dash-table">
            <table className="table">
              <thead><tr><th>{t('日')}</th><th style={{ textAlign: 'right' }}>{t('その日の数')}</th>{compare && <th style={{ textAlign: 'right' }}>{t('前の期間')}</th>}</tr></thead>
              <tbody>
                {data.dates.map((date, index) => (
                  <tr key={date}>
                    <td>{dayLabel(date)}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{pair.current[index]}</td>
                    {compare && <td className="tabular subdued" style={{ textAlign: 'right' }}>{pair.previous[index]}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <LineChart labels={data.dates} series={series} formatLabel={dayLabel} height={170} endLabel={countLabel} />
        )}
      </div>
      <div className="dash-foot">
        <span>{t('{count} 件から集計', { count: formatNumber(current + previous) })}</span>
        <button className="link-quiet" onClick={() => navigate(path(to))}>{t('詳細を見る')}</button>
      </div>
    </div>
  );
};

const BarCard = ({ title, hint, total, to, children }: { title: string; hint: string; total: number; to: string; children: ReactNode }) => {
  const { path } = useWorkspace();
  const navigate = useNavigate();
  return (
    <div className="dash-card">
      <div className="dash-card-head"><h3>{title} <span className="dash-hint" title={hint}><Info size={13} /></span></h3></div>
      <div className="dash-value">{countLabel(total)}</div>
      <div className="dash-sub">{t('いまの数')}</div>
      <div className="dash-body">{total === 0 ? <div className="dash-empty"><span>{t('対応中のものはありません')}</span></div> : children}</div>
      <div className="dash-foot">
        <span>{t('{count} 件から集計', { count: formatNumber(total) })}</span>
        <button className="link-quiet" onClick={() => navigate(path(to))}>{t('詳細を見る')}</button>
      </div>
    </div>
  );
};

const MiniTable = ({ object, records, relations, columns }: { object: ObjectDefinition; records: RecordRow[]; relations: Record<string, RelationTitle>; columns: string[] }) => {
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const fields = columns.map((key) => object.fields.find((field) => field.key === key)).filter((field) => field !== undefined);
  return (
    <table className="table">
      <thead>
        <tr>
          <th>ID</th>
          <th>{object.fields.find((field) => field.key === object.titleField)?.label}</th>
          {fields.map((field) => <th key={field.key}>{field.label}</th>)}
          <th style={{ textAlign: 'right' }}>{t('更新')}</th>
        </tr>
      </thead>
      <tbody>
        {records.map((record) => (
          <tr key={record.id} className="clickable" onClick={() => navigate(path(`/o/${object.key}/${record.id}`))}>
            <td className="id">{identifierOf(object, record)}</td>
            <td className="primary">{titleOf(object, record)}</td>
            {fields.map((field) => (
              <td key={field.key}>
                {field.type === 'select' ? <Badge option={optionOf(field.config.options, record.data[field.key])} /> : <FieldDisplay field={field} value={record.data[field.key]} relations={relations} />}
              </td>
            ))}
            <td className="subdued" style={{ textAlign: 'right' }}>{shortDate(record.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

// 上の段の小さなカード（cve の「対応中」「開示の期限が近い」の形）
const StatCard = ({ title, value, sub, onOpen, tone }: { title: string; value: number; sub: ReactNode; onOpen: () => void; tone?: 'danger' | 'warning' }) => (
  <div className="ov-stat">
    <div className="ov-stat-head">
      <span>{title}</span>
      <button className="link" onClick={onOpen}>{t('一覧を見る')}</button>
    </div>
    <div className={`ov-stat-value ${tone ?? ''}`}>{countLabel(value)}</div>
    <div className="ov-stat-sub">{sub}</div>
  </div>
);

const METRICS: { key: keyof Dashboard['series']; label: string }[] = [
  { key: 'findingsFound', label: '見つかった所見' },
  { key: 'findingsClosed', label: '閉じた所見' },
  { key: 'tasksDone', label: '終わった作業' },
];

// 概要の大きなグラフ。指標を選べる
const OverviewChart = ({ data }: { data: Dashboard }) => {
  const [metric, setMetric] = useState<keyof Dashboard['series']>('findingsFound');
  const pair = data.series[metric];
  const current = sum(pair.current);
  const previous = sum(pair.previous);
  const range = rangeLabel(data.dates);
  const previousRange = rangeLabel(data.previousDates);
  return (
    <div className="ov-chart">
      <div className="ov-chart-figures">
        <div>
          <select className="ov-metric" value={metric} onChange={(event) => setMetric(event.target.value as keyof Dashboard['series'])} aria-label={t('指標')}>
            {METRICS.map((item) => <option key={item.key} value={item.key}>{t(item.label)}</option>)}
          </select>
          <div className="ov-figure">{countLabel(current)} <Delta current={current} previous={previous} /></div>
          <div className="ov-figure-sub">{range}</div>
        </div>
        <div>
          <div className="ov-figure-label">{t('前の期間')}</div>
          <div className="ov-figure muted">{countLabel(previous)}</div>
          <div className="ov-figure-sub">{previousRange}</div>
        </div>
      </div>
      <LineChart
        labels={data.dates}
        series={[
          { name: t('今の期間（累計）'), values: cumulative(pair.current), color: SERIES.current },
          { name: t('前の期間（累計）'), values: cumulative(pair.previous), color: SERIES.previous },
        ]}
        formatLabel={dayLabel}
        height={200}
      />
      <Legend items={[{ name: t('今の期間（累計）'), color: SERIES.current }, { name: t('前の期間（累計）'), color: SERIES.previous }]} />
    </div>
  );
};

// 右の「いまの状況」: 気をつけることと、案件ごとの対応中の所見
const NowPanel = ({ data }: { data: Dashboard }) => {
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(false);
  const critical = data.openFindingsBySeverity.find((row) => row.severity === 'critical')?.count ?? 0;
  const notes = [
    critical > 0 && t('対応中の Critical が {count} 件あります。', { count: critical }),
    data.overdueTasks > 0 && t('期限を過ぎた作業が {count} 件あります。', { count: data.overdueTasks }),
  ].filter(Boolean) as string[];
  return (
    <aside className="ov-side">
      {!hidden && (
        <>
          <div className="ov-side-head">
            <h3>{t('いまの状況')}</h3>
            <button className="ov-close" title={t('閉じる')} onClick={() => setHidden(true)}><X size={16} /></button>
          </div>
          <p className="ov-note">{notes.length ? notes.join(' ') : t('いま気をつけることはありません。')}</p>
        </>
      )}
      <h3>{t('案件ごとの対応中')}</h3>
      <div className="ov-list">
        {data.openFindingsByProject.length === 0 && <p className="muted">{t('対応中の所見はありません。')}</p>}
        {data.openFindingsByProject.slice(0, 6).map((row) => (
          <div key={row.id} className="ov-list-row" onClick={() => navigate(path(`/o/project/${row.id}`))}>
            <span>{row.title}</span>
            <span className="tabular">{countLabel(row.count)}</span>
          </div>
        ))}
      </div>
    </aside>
  );
};

export const HomePage = () => {
  const { me, path } = useWorkspace();
  const navigate = useNavigate();
  const [days, setDays] = useState(28);
  const [compare, setCompare] = useState(true);
  const dashboard = useDashboard(days);
  const findingObject = useObject('finding');
  const taskObject = useObject('task');
  const targetObject = useObject('target');
  const findings = useRecords('finding', { filters: [{ field: 'status', op: 'in', value: ['triage', 'confirmed', 'reported'] }, { field: 'severity', op: 'in', value: ['critical', 'high'] }], sorts: [{ field: 'severity', direction: 'asc' }] });
  const tasks = useRecords('task', { filters: [{ field: 'status', op: 'in', value: OPEN_TASK }, { field: 'assignee', op: 'eq', value: me.user.id }], sorts: [{ field: 'priority', direction: 'asc' }] });
  const targets = useRecords('target');
  const data = dashboard.data;
  const now = new Date();

  const nowHour = now.getHours();
  const openFindings = data ? sum(data.openFindingsBySeverity.map((row) => row.count)) : 0;
  const urgent = data ? sum(data.openFindingsBySeverity.filter((row) => row.severity === 'critical' || row.severity === 'high').map((row) => row.count)) : 0;
  const severityRows = SEVERITY_OPTIONS.map((option) => ({
    key: option.value,
    label: <Badge option={option} />,
    value: data?.openFindingsBySeverity.find((row) => row.severity === option.value)?.count ?? 0,
    onClick: () => navigate(path('/o/finding')),
  }));

  return (
    <div className="page dash" style={{ opacity: dashboard.isPlaceholderData ? 0.6 : 1 }}>
      <h1 className="date-title">{t('{weekday}、', { weekday: now.toLocaleDateString(locale(), { weekday: 'long' }) })}<span>{now.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}</span></h1>
      <WelcomeTour />
      <GettingStarted />

      <div className="ov-head">
        <h2>{t('概要')}</h2>
        <button className="btn" onClick={() => navigate(path('/o/finding'))}>{t('対応中を開く')}</button>
      </div>
      {data && (
        <div className="ov">
          <div className="ov-main">
            <div className="ov-stats">
              <StatCard title={t('対応中の所見')} value={openFindings} sub={t('Critical・High {count} 件', { count: urgent })} onOpen={() => navigate(path('/o/finding'))} />
              <StatCard title={t('対応中の作業')} value={sum(data.tasksByStatus.filter((row) => OPEN_TASK.includes(row.status ?? '')).map((row) => row.count))} sub={t('未着手・作業中・確認待ち')} onOpen={() => navigate(path('/o/task'))} />
              <StatCard title={t('期限を過ぎた作業')} value={data.overdueTasks} sub={t('終わっていないもの')} onOpen={() => navigate(path('/o/task'))} tone={data.overdueTasks > 0 ? 'danger' : undefined} />
            </div>
            <OverviewChart key={days} data={data} />
          </div>
          <NowPanel data={data} />
        </div>
      )}

      <div className="section-head" style={{ marginTop: 48 }}>
        <h2 style={{ fontSize: 20, lineHeight: '28px' }}>{t('パフォーマンス')}</h2>
      </div>
      <div className="dash-filters">
        <label className="dash-pill">
          {t('日付範囲')}<span className="dash-pill-sep" /><span className="dash-pill-value">{t(RANGES.find((range) => range.days === days)?.label ?? '')}</span><ChevronDown size={14} />
          <select value={days} onChange={(event) => setDays(Number(event.target.value))} aria-label={t('日付範囲')}>
            {RANGES.map((range) => <option key={range.days} value={range.days}>{t(range.label)}</option>)}
          </select>
        </label>
        <button className="dash-pill" onClick={() => setCompare(!compare)}>
          {compare ? <X size={14} /> : <Plus size={14} />} {t('比較')}{compare && <><span className="dash-pill-sep" /><span className="dash-pill-value">{t('前の期間')}</span></>}
        </button>
      </div>

      {data && (
        <div className="dash-grid">
          <div className="dash-card">
            <div className="dash-card-head"><h3>{t('今日の動き')} <span className="dash-hint" title={t('今日 0 時からの、記録の作成・変更・コメントなどの数')}><Info size={13} /></span></h3></div>
            <div className="dash-value">{countLabel(sum(data.activity.today))}</div>
            <div className="dash-sub">{t('昨日のこの時刻まで: {count} 件', { count: formatNumber(sum(data.activity.yesterday.slice(0, nowHour + 1))) })}</div>
            <div className="dash-body">
            <LineChart
              endLabel={countLabel}
              labels={Array.from({ length: 24 }, (_, hour) => String(hour))}
              series={[
                { name: t('今日'), values: cumulative(data.activity.today).map((value, hour) => (hour <= nowHour ? value : null)), color: SERIES.current },
                { name: t('昨日'), values: cumulative(data.activity.yesterday), color: SERIES.previous },
              ]}
              formatLabel={hourLabel}
              height={170}
            />
            </div>
            <div className="dash-foot"><span>{t('今日 {count} 件から集計', { count: formatNumber(sum(data.activity.today)) })}</span><span /></div>
          </div>
          <MetricCard title={t('見つかった所見')} hint={t('この期間に作られた所見の数（累計）')} to="/o/finding" pair={data.series.findingsFound} data={data} compare={compare} />
          <MetricCard title={t('閉じた所見')} hint={t('この期間に修正済み・対応しないになった所見の数（累計）')} to="/o/finding" pair={data.series.findingsClosed} data={data} compare={compare} />
          <MetricCard title={t('終わった作業')} hint={t('この期間に完了になった作業の数（累計）')} to="/o/task" pair={data.series.tasksDone} data={data} compare={compare} />
          <BarCard title={t('対応中の所見（深刻度）')} hint={t('いま対応中の所見を深刻度で分けた数')} to="/o/finding" total={openFindings}>
            <BarList rows={severityRows} />
          </BarCard>
          <BarCard title={t('案件ごとの対応中の所見')} hint={t('いま対応中の所見を案件で分けた数')} to="/o/project" total={openFindings}>
            {data.openFindingsByProject.length ? (
              <BarList rows={data.openFindingsByProject.map((row) => ({ key: row.id, label: row.title, value: row.count, onClick: () => navigate(path(`/o/project/${row.id}`)) }))} />
            ) : (
              <p className="muted">{t('対応中の所見はありません')}</p>
            )}
          </BarCard>
        </div>
      )}

      {targetObject && (targets.data?.records.length ?? 0) > 0 && (
        <>
          <div className="section-head" style={{ marginTop: 48 }}>
            <h2>{t('対象機器')}</h2>
            <div className="actions"><button className="link" onClick={() => navigate(path('/o/target'))}>{t('すべて見る')}</button></div>
          </div>
          <div className="device-strip">
            {targets.data!.records.slice(0, 20).map((record) => (
              <button key={record.id} className="device-card" onClick={() => navigate(path(`/o/target/${record.id}`))}>
                <img src={deviceArt(record.data.kind)} alt="" />
                <span className="mono subdued">{identifierOf(targetObject, record)}</span>
                <span className="device-card-title">{titleOf(targetObject, record)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="section-head" style={{ marginTop: 48 }}><h2>{t('Critical・High の所見')}</h2></div>
      {findingObject && findings.data?.records.length ? (
        <MiniTable object={findingObject} records={findings.data.records.slice(0, 8)} relations={findings.data.relations} columns={['severity', 'status', 'project']} />
      ) : (
        <Empty image="/reflex/security/shield-lock.svg" title={t('対応中の Critical・High はありません')} />
      )}

      <div className="section-head" style={{ marginTop: 48 }}><h2>{t('自分の作業')}</h2></div>
      {taskObject && tasks.data?.records.length ? (
        <MiniTable object={taskObject} records={tasks.data.records} relations={tasks.data.relations} columns={['priority', 'status', 'dueDate']} />
      ) : (
        <Empty image="/reflex/tools/logic-analyzer.svg" title={t('手元の作業はありません')} />
      )}
    </div>
  );
};
