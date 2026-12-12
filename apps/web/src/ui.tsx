import type { ObjectDefinition, SelectOption, Tone } from '@bench/shared';
import { Box, Briefcase, Bug, CircleCheck, Cpu, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Member, RecordRow } from './api';

export const OBJECT_ICONS: Record<string, LucideIcon> = { briefcase: Briefcase, cpu: Cpu, bug: Bug, check: CircleCheck, box: Box };
export const objectIcon = (object: ObjectDefinition | undefined): LucideIcon => OBJECT_ICONS[object?.icon ?? 'box'] ?? Box;

export const identifierOf = (object: ObjectDefinition | undefined, record: Pick<RecordRow, 'number'>): string => `${object?.prefix ?? '?'}-${record.number}`;
export const titleOf = (object: ObjectDefinition | undefined, record: RecordRow): string => String(record.data[object?.titleField ?? 'name'] ?? '') || '（無題）';

// reflex-design の図版。種類の値と同じ名前の SVG を出す。
const DEVICE_ART = new Set(['router', 'ip-camera', 'smart-lock', 'smart-speaker', 'car-ecu', 'ev-charger', 'drone', 'robot-arm', 'medical-device', 'wearable', 'smartphone']);
export const hasDeviceArt = (value: unknown): boolean => typeof value === 'string' && (DEVICE_ART.has(value) || value === 'pcb');
export const deviceArt = (kind: unknown): string => (typeof kind === 'string' && DEVICE_ART.has(kind) ? `/reflex/devices/${kind}.svg` : '/reflex/boards/pcb.svg');
export const OBJECT_ART: Record<string, string> = {
  project: '/reflex/scenes/hero-firmware-analysis.svg',
  target: '/reflex/devices/router.svg',
  finding: '/reflex/security/bug.svg',
  task: '/reflex/tools/logic-analyzer.svg',
};

export const optionOf = (options: SelectOption[] | undefined, value: unknown): SelectOption | undefined => options?.find((option) => option.value === value);

export const TONE_COLOR: Record<Tone, string> = { gray: '#a3acba', violet: '#533afd', blue: '#0570de', green: '#1ea672', amber: '#d97917', orange: '#ea580c', red: '#df1b41' };

export const Badge = ({ option }: { option: SelectOption | undefined }) =>
  option ? (
    // cve.reflex-hs.jp と同じ色の入れ方: 文字は黒、深刻度と優先度だけしるしを付ける（赤は Critical と至急だけ）
    <span className="tag">
      {LEVEL_VALUES.has(option.value) && <PriorityIcon value={option.value} />}
      {option.label}
    </span>
  ) : null;
const LEVEL_VALUES = new Set(['critical', 'urgent', 'high', 'medium', 'low', 'info']);

export const Avatar = ({ member }: { member: Member | undefined }) =>
  member ? (
    <span className="avatar" title={member.name}>
      {member.name.slice(0, 1).toUpperCase()}
    </span>
  ) : null;

// Linear の状態のしるし。選択肢の並びの位置で、点線の丸 → 空の丸 → 半分 → チェックと変える。
export const StatusIcon = ({ options, value, size = 14 }: { options: SelectOption[] | undefined; value: unknown; size?: number }) => {
  const list = options ?? [];
  const index = list.findIndex((option) => option.value === value);
  const option = list[index];
  const color = option ? TONE_COLOR[option.tone] : '#a3acba';
  const ratio = list.length > 1 && index >= 0 ? index / (list.length - 1) : 0;
  const r = 6;
  if (option?.tone === 'green' || ratio === 1) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14">
        <circle cx="7" cy="7" r="6.5" fill={color} />
        <path d="M4.2 7.2l1.9 1.9 3.8-4" stroke="#fff" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (index <= 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 14 14">
        <circle cx="7" cy="7" r={r} stroke={color} strokeWidth="1.5" fill="none" strokeDasharray="2 2" />
      </svg>
    );
  }
  const angle = ratio * 2 * Math.PI;
  const x = 7 + 3.5 * Math.sin(angle);
  const y = 7 - 3.5 * Math.cos(angle);
  return (
    <svg width={size} height={size} viewBox="0 0 14 14">
      <circle cx="7" cy="7" r={r} stroke={color} strokeWidth="1.5" fill="none" />
      <path d={`M7 7 L7 3.5 A3.5 3.5 0 ${ratio > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`} fill={color} />
    </svg>
  );
};

// Linear の優先度のしるし（棒 3 本・緊急は四角）
export const PriorityIcon = ({ value }: { value: unknown }) => {
  if (value === 'urgent' || value === 'critical') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14">
        <rect x="1" y="1" width="12" height="12" rx="3" fill="#df1b41" />
        <rect x="6.25" y="3.5" width="1.5" height="4.5" rx=".5" fill="#fff" />
        <rect x="6.25" y="9" width="1.5" height="1.5" rx=".5" fill="#fff" />
      </svg>
    );
  }
  const level = { high: 3, medium: 2, low: 1 }[String(value)] ?? 0;
  return (
    <svg width="14" height="14" viewBox="0 0 14 14">
      {[0, 1, 2].map((bar) => (
        <rect key={bar} x={2 + bar * 4} y={9 - bar * 3} width="2.5" height={3 + bar * 3} rx=".6" fill={bar < level ? '#5d606b' : '#d3d4d9'} />
      ))}
    </svg>
  );
};

export const Md = ({ children }: { children: string }) => (
  // 生の HTML は描かない（react-markdown の既定）。リンクは http(s) と内部だけにする。
  <Markdown
    remarkPlugins={[remarkGfm]}
    urlTransform={(url) => (/^(https?:|#|\/)/i.test(url) ? url : '')}
    components={{ a: ({ href, children: label }) => <a href={href} target="_blank" rel="noreferrer noopener" className="link">{label}</a> }}
  >
    {children}
  </Markdown>
);

export const Empty = ({ image, title, children }: { image: string; title: string; children?: ReactNode }) => (
  <div className="empty">
    <img src={image} alt="" />
    <h2>{title}</h2>
    {children}
  </div>
);

export const shortDate = (value: string): string => {
  const date = new Date(value);
  if (date.toDateString() === new Date().toDateString()) return date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('ja-JP', { month: 'short', day: 'numeric' });
};
export const fullDate = (value: string): string => new Date(value).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

export const useToast = () => {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 2800);
    return () => clearTimeout(timer);
  }, [message]);
  return { show: setMessage, node: message ? <div className="toast">{message}</div> : null };
};

export const Dialog = ({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) => (
  <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()} onKeyDown={(event) => event.key === 'Escape' && onClose()}>
    <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
      <header>
        <h2>{title}</h2>
      </header>
      <div className="dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </div>
  </div>
);

// 外を押したら閉じる小さな箱
export const Popover = ({ trigger, children, align = 'left' }: { trigger: (toggle: () => void, open: boolean) => ReactNode; children: (close: () => void) => ReactNode; align?: 'left' | 'right' }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  return (
    <div className="popover-anchor" ref={ref}>
      {trigger(() => setOpen((current) => !current), open)}
      {open && <div className={`popover ${align}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
};
