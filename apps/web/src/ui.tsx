import type { ObjectDefinition, SelectOption } from '@bench/shared';
import {
  Box,
  Briefcase,
  Bug,
  CircleCheck,
  Cpu,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Member, RecordRow } from './api';

export const OBJECT_ICONS: Record<string, LucideIcon> = {
  briefcase: Briefcase,
  cpu: Cpu,
  bug: Bug,
  check: CircleCheck,
  box: Box,
};
export const objectIcon = (object: ObjectDefinition | undefined): LucideIcon => OBJECT_ICONS[object?.icon ?? 'box'] ?? Box;

export const identifierOf = (object: ObjectDefinition | undefined, record: Pick<RecordRow, 'number'>): string =>
  `${object?.prefix ?? '?'}-${record.number}`;

export const titleOf = (object: ObjectDefinition | undefined, record: RecordRow): string =>
  String(record.data[object?.titleField ?? 'name'] ?? '') || '（無題）';

// reflex-design の図版。種類の値と同じ名前の SVG を探す。
const DEVICE_ART = new Set([
  'router', 'ip-camera', 'smart-lock', 'smart-speaker', 'car-ecu', 'ev-charger', 'drone', 'robot-arm', 'medical-device', 'wearable', 'smartphone',
]);
export const deviceArt = (kind: unknown): string => (typeof kind === 'string' && DEVICE_ART.has(kind) ? `/reflex/devices/${kind}.svg` : '/reflex/boards/pcb.svg');

export const OBJECT_ART: Record<string, string> = {
  project: '/reflex/scenes/hero-firmware-analysis.svg',
  target: '/reflex/devices/router.svg',
  finding: '/reflex/security/bug.svg',
  task: '/reflex/tools/logic-analyzer.svg',
};

export const optionOf = (options: SelectOption[] | undefined, value: unknown): SelectOption | undefined =>
  options?.find((option) => option.value === value);

export const Chip = ({ option }: { option: SelectOption | undefined }) =>
  option ? (
    <span className="chip">
      <span className={`dot tone-${option.tone}`} />
      {option.label}
    </span>
  ) : null;

export const Severity = ({ option }: { option: SelectOption | undefined }) =>
  option ? <span className={`severity tone-${option.tone}`}>{option.label}</span> : null;

export const Avatar = ({ member }: { member: Member | undefined }) =>
  member ? (
    <span className="avatar" title={member.name}>
      {member.name.slice(0, 1).toUpperCase()}
    </span>
  ) : null;

export const Md = ({ children }: { children: string }) => (
  // 生の HTML は描かない（react-markdown の既定）。リンクは http(s) だけにする。
  <Markdown
    remarkPlugins={[remarkGfm]}
    urlTransform={(url) => (/^(https?:|#|\/)/i.test(url) ? url : '')}
    components={{ a: ({ href, children: label }) => <a href={href} target="_blank" rel="noreferrer noopener">{label}</a> }}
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
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
};

export const fullDate = (value: string): string => new Date(value).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });

export const Toast = ({ message, onDone }: { message: string | null; onDone: () => void }) => {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, 2600);
    return () => clearTimeout(timer);
  }, [message, onDone]);
  return message ? <div className="toast">{message}</div> : null;
};

export const useToast = () => {
  const [message, setMessage] = useState<string | null>(null);
  return { message, show: setMessage, clear: () => setMessage(null) };
};

export const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => (
  <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <div className="modal" role="dialog" aria-label={title} onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <h2>{title}</h2>
      {children}
    </div>
  </div>
);
