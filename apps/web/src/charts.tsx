import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// グラフの部品。線は 2px、格子は 1px の薄い灰、今の期間は紫、比べる期間は灰。
export const SERIES = { current: '#533afd', previous: '#c0c8d2' };
const GRID = '#ebeef1';
const AXIS_TEXT = '#687385';

const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

// 目盛りのきりのよい上限（1・2・5 の倍数）
const niceMax = (value: number) => {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((candidate) => candidate * power >= value)!;
  return step * power;
};

export const formatNumber = (value: number) => new Intl.NumberFormat('ja-JP', { notation: value >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(value);

type LineSeries = { name: string; values: (number | null)[]; color: string };

export const LineChart = ({ labels, series, height = 160, formatLabel = (label) => label }: { labels: string[]; series: LineSeries[]; height?: number; formatLabel?: (label: string) => string }) => {
  const { ref, width } = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const padding = { top: 10, right: 8, bottom: 22, left: 28 };
  const plotWidth = Math.max(width - padding.left - padding.right, 1);
  const plotHeight = height - padding.top - padding.bottom;
  const max = niceMax(Math.max(0, ...series.flatMap((item) => item.values.filter((value): value is number => value !== null))));
  const x = (index: number) => padding.left + (labels.length <= 1 ? plotWidth / 2 : (index / (labels.length - 1)) * plotWidth);
  const y = (value: number) => padding.top + plotHeight - (value / max) * plotHeight;
  const path = (values: (number | null)[]) => {
    let d = '';
    values.forEach((value, index) => {
      if (value === null) return;
      d += `${d && values[index - 1] !== null ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
    });
    return d;
  };
  const onMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left - padding.left) / plotWidth;
    setHover(Math.min(labels.length - 1, Math.max(0, Math.round(ratio * (labels.length - 1)))));
  };
  const tooltipLeft = hover === null ? 0 : Math.min(Math.max(x(hover) - 70, 0), Math.max(width - 150, 0));

  return (
    <div ref={ref} className="chart" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={series.map((item) => item.name).join('・')}>
          <line x1={padding.left} x2={width - padding.right} y1={y(0)} y2={y(0)} stroke={GRID} />
          <line x1={padding.left} x2={width - padding.right} y1={y(max)} y2={y(max)} stroke={GRID} />
          <text x={padding.left - 6} y={y(max) + 4} textAnchor="end" fontSize="11" fill={AXIS_TEXT} className="tabular">{formatNumber(max)}</text>
          <text x={padding.left - 6} y={y(0) + 4} textAnchor="end" fontSize="11" fill={AXIS_TEXT} className="tabular">0</text>
          <text x={padding.left} y={height - 4} fontSize="11" fill={AXIS_TEXT}>{formatLabel(labels[0] ?? '')}</text>
          <text x={width - padding.right} y={height - 4} fontSize="11" fill={AXIS_TEXT} textAnchor="end">{formatLabel(labels[labels.length - 1] ?? '')}</text>
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padding.top} y2={y(0)} stroke="#d8dee4" />}
          {[...series].reverse().map((item) => (
            <path key={`${item.name}-${item.values.join(",")}`} className="chart-line" pathLength={1} d={path(item.values)} fill="none" stroke={item.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {hover !== null &&
            series.map((item) =>
              item.values[hover] !== null && item.values[hover] !== undefined ? (
                <circle key={item.name} cx={x(hover)} cy={y(item.values[hover]!)} r="4" fill={item.color} stroke="#fff" strokeWidth="2" />
              ) : null,
            )}
        </svg>
      )}
      {hover !== null && (
        <div className="chart-tooltip" style={{ left: tooltipLeft }}>
          <div className="chart-tooltip-label">{formatLabel(labels[hover] ?? '')}</div>
          {series.map((item) => (
            <div key={item.name} className="chart-tooltip-row">
              <span className="line-key" style={{ background: item.color }} />
              <strong>{item.values[hover] === null || item.values[hover] === undefined ? '—' : formatNumber(item.values[hover]!)}</strong>
              <span>{item.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const Legend = ({ items }: { items: { name: string; color: string }[] }) => (
  <div className="chart-legend">
    {items.map((item) => (
      <span key={item.name}><span className="line-key" style={{ background: item.color }} /> {item.name}</span>
    ))}
  </div>
);

// 横棒。行の名前と値は文字の色、棒は 1 色（大きさだけを表す）。
export const BarList = ({ rows, color = SERIES.current }: { rows: { key: string; label: ReactNode; value: number; onClick?: () => void }[]; color?: string }) => {
  const max = Math.max(1, ...rows.map((row) => row.value));
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div className="bar-list">
      {rows.map((row) => (
        <div
          key={row.key}
          className={`bar-row ${row.onClick ? 'clickable' : ''} ${hover === row.key ? 'hover' : ''}`}
          onPointerEnter={() => setHover(row.key)}
          onPointerLeave={() => setHover(null)}
          onClick={row.onClick}
          tabIndex={row.onClick ? 0 : undefined}
          title={`${typeof row.label === 'string' ? row.label : ''} ${row.value}`}
        >
          <div className="bar-label">{row.label}</div>
          <div className="bar-track">
            {row.value > 0 && <div className="bar-fill" style={{ width: `${(row.value / max) * 100}%`, background: color }} />}
            <span className="bar-value tabular">{formatNumber(row.value)}</span>
          </div>
        </div>
      ))}
    </div>
  );
};

// 前の期間との差。上がって良いか悪いかで色を変える
export const Delta = ({ current, previous, upIsGood = true }: { current: number; previous: number; upIsGood?: boolean }) => {
  if (previous === 0) return <span className="delta">{current === 0 ? '±0' : '新しく'}</span>;
  const change = (current - previous) / previous;
  const good = change === 0 ? null : change > 0 === upIsGood;
  return (
    <span className={`delta ${good === null ? '' : good ? 'good' : 'bad'}`}>
      {change > 0 ? '+' : ''}
      {(change * 100).toFixed(change !== 0 && Math.abs(change) < 0.1 ? 1 : 0)}%
    </span>
  );
};
