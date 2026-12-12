import { CHANNEL_OPTIONS, DEADLINE_SOON_DAYS, SEVERITY_OPTIONS, STALE_REPLY_DAYS, type ObjectDefinition } from '@bench/shared';
import { Search, Table2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { RecordRow, RelationTitle } from '../api';
import { BarList, Delta, formatNumber, Legend, LineChart, SERIES } from '../charts';
import { useObject, useWorkspace } from '../context';
import { useDashboard, type Dashboard, type Pair } from '../dashboard';
import { FieldDisplay } from '../fields';
import { Badge, deviceArt, Empty, identifierOf, optionOf, shortDate, titleOf } from '../ui';
import { useRecords } from './RecordList';

const RANGES = [
  { days: 7, label: '過去 7 日' },
  { days: 28, label: '過去 4 週間' },
  { days: 90, label: '過去 3 か月' },
];
const OPEN_TASK = ['todo', 'inProgress', 'review'];
const WEEKDAYS = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'];
const dayLabel = (date: string) => {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
};
const hourLabel = (hour: string) => `${hour}:00`;
const cumulative = (values: number[]) => values.reduce<number[]>((sums, value, index) => [...sums, (sums[index - 1] ?? 0) + value], []);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const openPalette = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));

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

// 上の段の小さなカード（cve の「対応中」「開示の期限が近い」の形）
const StatCard = ({ title, value, sub, onOpen, tone }: { title: string; value: number; sub: ReactNode; onOpen: () => void; tone?: 'danger' | 'warning' }) => (
  <div className="ov-stat">
    <div className="ov-stat-head">
      <span>{title}</span>
      <button className="link" onClick={onOpen}>一覧を見る</button>
    </div>
    <div className={`ov-stat-value ${tone ?? ''}`}>{formatNumber(value)} 件</div>
    <div className="ov-stat-sub">{sub}</div>
  </div>
);

const METRICS: { key: keyof Dashboard['series']; label: string }[] = [
  { key: 'reportsSent', label: '報告した数' },
  { key: 'findingsFound', label: '見つかった所見' },
  { key: 'findingsClosed', label: '閉じた所見' },
  { key: 'tasksDone', label: '終わった作業' },
  { key: 'aiJobs', label: 'AI への依頼' },
];

// 概要の大きなグラフ。指標を選べる
const OverviewChart = ({ data }: { data: Dashboard }) => {
  const [metric, setMetric] = useState<keyof Dashboard['series']>('reportsSent');
  const pair = data.series[metric];
  const current = sum(pair.current);
  const previous = sum(pair.previous);
  const range = `${dayLabel(data.dates[0]!)}〜${dayLabel(data.dates[data.dates.length - 1]!)}`;
  const previousRange = `${dayLabel(data.previousDates[0]!)}〜${dayLabel(data.previousDates[data.previousDates.length - 1]!)}`;
  return (
    <div className="ov-chart">
      <div className="ov-chart-figures">
        <div>
          <select className="ov-metric" value={metric} onChange={(event) => setMetric(event.target.value as keyof Dashboard['series'])} aria-label="指標">
            {METRICS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
          </select>
          <div className="ov-figure">{formatNumber(current)} 件 <Delta current={current} previous={previous} /></div>
          <div className="ov-figure-sub">{range}</div>
        </div>
        <div>
          <div className="ov-figure-label">前の期間</div>
          <div className="ov-figure muted">{formatNumber(previous)} 件</div>
          <div className="ov-figure-sub">{previousRange}</div>
        </div>
      </div>
      <LineChart
        labels={data.dates}
        series={[
          { name: '今の期間（累計）', values: cumulative(pair.current), color: SERIES.current },
          { name: '前の期間（累計）', values: cumulative(pair.previous), color: SERIES.previous },
        ]}
        formatLabel={dayLabel}
        height={200}
      />
      <Legend items={[{ name: '今の期間（累計）', color: SERIES.current }, { name: '前の期間（累計）', color: SERIES.previous }]} />
    </div>
  );
};

// 右の灰色の「推奨」。数が 0 の項目は出さない
const Suggestions = ({ data }: { data: Dashboard }) => {
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [hidden, setHidden] = useState(false);
  const critical = data.openFindingsBySeverity.find((row) => row.severity === 'critical')?.count ?? 0;
  const items = [
    { count: data.reports.overdue, text: `開示の期限を過ぎた報告が ${data.reports.overdue} 件あります`, action: '期限を確かめる', to: '/o/report?preset=deadline' },
    { count: data.reports.actionSoon, text: `3 日以内が期限の次の一手が ${data.reports.actionSoon} 件あります`, action: '報告を見る', to: '/o/report' },
    { count: data.reports.stale, text: `${STALE_REPLY_DAYS} 日以上動きのない返事待ちが ${data.reports.stale} 件あります`, action: '催促を考える', to: '/o/report?preset=stale' },
    { count: data.reports.candidates, text: `まだ報告していない候補が ${data.reports.candidates} 件あります`, action: '候補を見る', to: '/o/report' },
    { count: critical, text: `対応中の Critical の所見が ${critical} 件あります`, action: '所見を見る', to: '/o/finding?preset=severe' },
    { count: data.overdueTasks, text: `期限を過ぎた作業が ${data.overdueTasks} 件あります`, action: '作業を見る', to: '/o/task' },
  ].filter((item) => item.count > 0);
  return (
    <aside className="ov-side">
      {!hidden && (
        <div className="ov-side-block">
          <div className="ov-side-head"><h3>推奨</h3><button className="guide-close" title="閉じる" onClick={() => setHidden(true)}><X size={14} /></button></div>
          {items.length === 0 ? (
            <p className="muted">いま急ぎのことはありません。</p>
          ) : (
            items.slice(0, 4).map((item) => (
              <div key={item.text} className="ov-suggestion">
                <p>{item.text}</p>
                <button className="link" onClick={() => navigate(path(item.to))}>{item.action}</button>
              </div>
            ))
          )}
        </div>
      )}
      <div className="ov-side-block">
        <h3>経路ごとの対応中</h3>
        {data.reports.channels.length === 0 ? (
          <p className="muted">対応中の報告はありません。</p>
        ) : (
          data.reports.channels.map((row) => (
            <div key={row.channel ?? 'none'} className="ov-channel">
              <span>{optionOf(CHANNEL_OPTIONS, row.channel)?.label ?? '未設定'}</span>
              <span className="tabular">{row.count} 件</span>
            </div>
          ))
        )}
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
      <h1 className="date-title">{WEEKDAYS[now.getDay()]}、<span>{now.getMonth() + 1}月{now.getDate()}日</span></h1>
      <button className="home-search" onClick={openPalette}><Search size={16} /> 記録・製品・CVE・呼び名で探す</button>

      <div className="section-head" style={{ marginTop: 40 }}>
        <h2 style={{ fontSize: 20, lineHeight: '28px' }}>概要</h2>
        <div className="actions"><button className="btn" onClick={() => navigate(path('/o/report'))}>報告を開く</button></div>
      </div>
      {data && (
        <div className="ov">
          <div className="ov-main">
            <div className="ov-stats">
              <StatCard title="対応中の報告" value={data.reports.open} sub={`返事待ち ${data.reports.stale} 件が ${STALE_REPLY_DAYS} 日以上動きなし`} onOpen={() => navigate(path('/o/report'))} />
              <StatCard title="開示の期限が近い" value={data.reports.deadlineSoon} sub={`${DEADLINE_SOON_DAYS} 日以内・期限を過ぎた ${data.reports.overdue} 件`} onOpen={() => navigate(path('/o/report?preset=deadline'))} tone={data.reports.overdue > 0 ? 'danger' : undefined} />
              <StatCard title="対応中の所見" value={openFindings} sub={`Critical・High ${urgent} 件`} onOpen={() => navigate(path('/o/finding?preset=severe'))} />
            </div>
            <OverviewChart key={days} data={data} />
          </div>
          <Suggestions data={data} />
        </div>
      )}

      <div className="section-head" style={{ marginTop: 48 }}>
        <h2 style={{ fontSize: 20, lineHeight: '28px' }}>詳しい数字</h2>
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
          <div className="dash-card">
            <div className="dash-card-head"><h3>今日の動き</h3></div>
            <div className="dash-value-row"><span className="dash-value">{formatNumber(sum(data.activity.today))}</span><span className="subdued">昨日のこの時刻まで {formatNumber(sum(data.activity.yesterday.slice(0, nowHour + 1)))}</span></div>
            <LineChart
              labels={Array.from({ length: 24 }, (_, hour) => String(hour))}
              series={[
                { name: '今日', values: cumulative(data.activity.today).map((value, hour) => (hour <= nowHour ? value : null)), color: SERIES.current },
                { name: '昨日', values: cumulative(data.activity.yesterday), color: SERIES.previous },
              ]}
              formatLabel={hourLabel}
              height={150}
            />
            <Legend items={[{ name: '今日', color: SERIES.current }, { name: '昨日', color: SERIES.previous }]} />
          </div>
          <MetricCard title="報告した数" pair={data.series.reportsSent} data={data} compare={compare} />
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
