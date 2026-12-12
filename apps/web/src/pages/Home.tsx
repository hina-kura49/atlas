import { SEVERITY_OPTIONS, type ObjectDefinition } from '@bench/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, type RecordRow, type RelationTitle } from '../api';
import { BarList, Delta, formatNumber, Legend, LineChart, SERIES } from '../charts';
import { useObject, useWorkspace } from '../context';
import { FieldDisplay } from '../fields';
import { Badge, deviceArt, Empty, identifierOf, optionOf, shortDate, titleOf } from '../ui';
import { useRecords } from './RecordList';

type Pair = { current: number[]; previous: number[] };
type Dashboard = {
  days: number;
  today: string;
  dates: string[];
  previousDates: string[];
  series: { findingsFound: Pair; findingsClosed: Pair; tasksDone: Pair; aiJobs: Pair };
  activity: { today: number[]; yesterday: number[] };
  openFindingsBySeverity: { severity: string | null; count: number }[];
  openFindingsByProject: { id: string; number: number; title: string; count: number }[];
  tasksByStatus: { status: string | null; count: number }[];
  overdueTasks: number;
};

const RANGES = [
  { days: 7, label: '過去 7 日' },
  { days: 28, label: '過去 4 週間' },
  { days: 90, label: '過去 3 か月' },
];
const OPEN_FINDING = ['triage', 'confirmed', 'reported'];
const OPEN_TASK = ['todo', 'inProgress', 'review'];
const dayLabel = (date: string) => {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
};
const hourLabel = (hour: string) => `${hour}:00`;
const cumulative = (values: number[]) => values.reduce<number[]>((sums, value, index) => [...sums, (sums[index - 1] ?? 0) + value], []);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

// 1 つの指標のカード。表で見るに切り替えられる
const MetricCard = ({ title, pair, data, compare, upIsGood = true }: { title: string; pair: Pair; data: Dashboard; compare: boolean; upIsGood?: boolean }) => {
  const [asTable, setAsTable] = useState(false);
  const current = sum(pair.current);
  const previous = sum(pair.previous);
  const series = [
    { name: '今の期間（累計）', values: cumulative(pair.current), color: SERIES.current },
    ...(compare ? [{ name: '前の期間（累計）', values: cumulative(pair.previous), color: SERIES.previous }] : []),
  ];
  return (
    <div className="dash-card">
      <div className="dash-card-head">
        <h3>{title}</h3>
        <button className={`btn btn-ghost icon-btn ${asTable ? 'on' : ''}`} title="表で見る" onClick={() => setAsTable(!asTable)}><Table2 /></button>
      </div>
      <div className="dash-value-row">
        <span className="dash-value">{formatNumber(current)}</span>
        {compare && <Delta current={current} previous={previous} upIsGood={upIsGood} />}
        {compare && <span className="subdued">前の期間 {formatNumber(previous)}</span>}
      </div>
      {asTable ? (
        <div className="dash-table">
          <table className="table">
            <thead><tr><th>日</th><th style={{ textAlign: 'right' }}>その日の数</th>{compare && <th style={{ textAlign: 'right' }}>前の期間</th>}</tr></thead>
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
        <LineChart labels={data.dates} series={series} formatLabel={dayLabel} height={150} />
      )}
      {compare && !asTable && <Legend items={series} />}
    </div>
  );
};

const BarCard = ({ title, total, children }: { title: string; total: number; children: ReactNode }) => (
  <div className="dash-card">
    <div className="dash-card-head"><h3>{title}</h3></div>
    <div className="dash-value-row"><span className="dash-value">{formatNumber(total)}</span><span className="subdued">いま</span></div>
    {children}
  </div>
);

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
          <th style={{ textAlign: 'right' }}>更新</th>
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

export const HomePage = () => {
  const { me, path, workspaceId } = useWorkspace();
  const navigate = useNavigate();
  const [days, setDays] = useState(28);
  const [compare, setCompare] = useState(true);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const dashboard = useQuery({
    queryKey: [workspaceId, 'dashboard', days, tz],
    queryFn: () => api<Dashboard>(`/w/${workspaceId}/dashboard?days=${days}&tz=${encodeURIComponent(tz)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const findingObject = useObject('finding');
  const taskObject = useObject('task');
  const targetObject = useObject('target');
  const findings = useRecords('finding', { filters: [{ field: 'status', op: 'in', value: OPEN_FINDING }, { field: 'severity', op: 'in', value: ['critical', 'high'] }], sorts: [{ field: 'severity', direction: 'asc' }] });
  const tasks = useRecords('task', { filters: [{ field: 'status', op: 'in', value: OPEN_TASK }, { field: 'assignee', op: 'eq', value: me.user.id }], sorts: [{ field: 'priority', direction: 'asc' }] });
  const targets = useRecords('target');
  const data = dashboard.data;

  const nowHour = new Date().getHours();
  const todayCumulative = data ? cumulative(data.activity.today).map((value, hour) => (hour <= nowHour ? value : null)) : [];
  const yesterdayCumulative = data ? cumulative(data.activity.yesterday) : [];
  const todayTotal = data ? sum(data.activity.today) : 0;
  const yesterdaySoFar = data ? sum(data.activity.yesterday.slice(0, nowHour + 1)) : 0;
  const openFindings = data ? sum(data.openFindingsBySeverity.map((row) => row.count)) : 0;
  const urgent = data ? sum(data.openFindingsBySeverity.filter((row) => row.severity === 'critical' || row.severity === 'high').map((row) => row.count)) : 0;
  const openTasks = data ? sum(data.tasksByStatus.filter((row) => OPEN_TASK.includes(row.status ?? '')).map((row) => row.count)) : 0;
  const severityRows = SEVERITY_OPTIONS.map((option) => ({
    key: option.value,
    label: <Badge option={option} />,
    value: data?.openFindingsBySeverity.find((row) => row.severity === option.value)?.count ?? 0,
    onClick: () => navigate(path('/o/finding')),
  }));

  return (
    <div className="page dash" style={{ opacity: dashboard.isPlaceholderData ? 0.6 : 1 }}>
      <h1 className="page-title" style={{ margin: '12px 0 20px' }}>今日</h1>

      <div className="today">
        <div className="today-main">
          <div className="today-label">今日の動き</div>
          <div className="today-hero tabular-off">{formatNumber(todayTotal)}</div>
          <div className="subdued" style={{ fontSize: 13 }}>作成・変更・コメント・ファイルの数。昨日のこの時刻までは {formatNumber(yesterdaySoFar)}</div>
          {data && (
            <>
              <LineChart
                labels={Array.from({ length: 24 }, (_, hour) => String(hour))}
                series={[
                  { name: '今日', values: todayCumulative, color: SERIES.current },
                  { name: '昨日', values: yesterdayCumulative, color: SERIES.previous },
                ]}
                formatLabel={hourLabel}
                height={180}
              />
              <Legend items={[{ name: '今日', color: SERIES.current }, { name: '昨日', color: SERIES.previous }]} />
            </>
          )}
        </div>
        <div className="today-side">
          {[
            { label: '対応中の所見', value: openFindings, to: '/o/finding' },
            { label: 'Critical・High の所見', value: urgent, to: '/o/finding', tone: urgent > 0 ? 'danger' : undefined },
            { label: '進めている作業', value: openTasks, to: '/o/task' },
            { label: '期限を過ぎた作業', value: data?.overdueTasks ?? 0, to: '/o/task', tone: (data?.overdueTasks ?? 0) > 0 ? 'warning' : undefined },
          ].map((item) => (
            <button key={item.label} className="today-stat" onClick={() => navigate(path(item.to))}>
              <span className="today-stat-label">{item.label}</span>
              <span className="today-stat-value">
                {formatNumber(item.value)}
                {item.tone && <span className={`badge ${item.tone}`}>{item.tone === 'danger' ? '要対応' : '遅れ'}</span>}
              </span>
              <ArrowRight size={14} className="today-stat-arrow" />
            </button>
          ))}
        </div>
      </div>

      <div className="section-head" style={{ marginTop: 48 }}>
        <h2 style={{ fontSize: 20, lineHeight: '28px' }}>概要</h2>
      </div>
      <div className="toolbar">
        <div className="segmented">
          {RANGES.map((range) => (
            <button key={range.days} className={days === range.days ? 'active' : ''} onClick={() => setDays(range.days)}>{range.label}</button>
          ))}
        </div>
        <label className="filter-pill on" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)} style={{ accentColor: 'var(--brand)', margin: 0 }} />
          前の期間と比べる
        </label>
      </div>

      {data && (
        <div className="dash-grid">
          <MetricCard title="見つかった所見" pair={data.series.findingsFound} data={data} compare={compare} />
          <MetricCard title="閉じた所見" pair={data.series.findingsClosed} data={data} compare={compare} />
          <MetricCard title="終わった作業" pair={data.series.tasksDone} data={data} compare={compare} />
          <MetricCard title="AI への依頼" pair={data.series.aiJobs} data={data} compare={compare} />
          <BarCard title="対応中の所見（深刻度）" total={openFindings}>
            <BarList rows={severityRows} />
          </BarCard>
          <BarCard title="案件ごとの対応中の所見" total={openFindings}>
            {data.openFindingsByProject.length ? (
              <BarList rows={data.openFindingsByProject.map((row) => ({ key: row.id, label: row.title, value: row.count, onClick: () => navigate(path(`/o/project/${row.id}`)) }))} />
            ) : (
              <p className="muted">対応中の所見はありません</p>
            )}
          </BarCard>
        </div>
      )}

      {targetObject && (targets.data?.records.length ?? 0) > 0 && (
        <>
          <div className="section-head" style={{ marginTop: 48 }}>
            <h2>対象機器</h2>
            <div className="actions"><button className="link" onClick={() => navigate(path('/o/target'))}>すべて見る</button></div>
          </div>
          <div className="device-strip">
            {targets.data!.records.slice(0, 8).map((record) => (
              <button key={record.id} className="device-card" onClick={() => navigate(path(`/o/target/${record.id}`))}>
                <img src={deviceArt(record.data.kind)} alt="" />
                <span className="mono subdued">{identifierOf(targetObject, record)}</span>
                <span className="device-card-title">{titleOf(targetObject, record)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="section-head" style={{ marginTop: 48 }}><h2>Critical・High の所見</h2></div>
      {findingObject && findings.data?.records.length ? (
        <MiniTable object={findingObject} records={findings.data.records.slice(0, 8)} relations={findings.data.relations} columns={['severity', 'status', 'project']} />
      ) : (
        <Empty image="/reflex/security/shield-lock.svg" title="対応中の Critical・High はありません" />
      )}

      <div className="section-head" style={{ marginTop: 48 }}><h2>自分の作業</h2></div>
      {taskObject && tasks.data?.records.length ? (
        <MiniTable object={taskObject} records={tasks.data.records} relations={tasks.data.relations} columns={['priority', 'status', 'dueDate']} />
      ) : (
        <Empty image="/reflex/tools/logic-analyzer.svg" title="手元の作業はありません" />
      )}
    </div>
  );
};
