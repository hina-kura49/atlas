import { addDays, DEADLINE_SOON_DAYS, OPEN_REPORT_STATUSES, STALE_REPLY_DAYS, type ViewFilter } from '@bench/shared';

// 左のメニューの「ショートカット」。URL の ?preset= で一覧の絞り込みを決める
export type Preset = { key: string; objectKey: string; label: string; filters: () => ViewFilter[] };

const today = () => new Date().toLocaleDateString('sv-SE');

export const PRESETS: Preset[] = [
  {
    key: 'stale',
    objectKey: 'report',
    label: `返事が ${STALE_REPLY_DAYS} 日以上ない`,
    filters: () => [
      { field: 'status', op: 'in', value: ['reported'] },
      { field: 'lastReplyAt', op: 'lte', value: addDays(today(), -STALE_REPLY_DAYS) },
    ],
  },
  {
    key: 'deadline',
    objectKey: 'report',
    label: '開示の期限が近い',
    filters: () => [
      { field: 'status', op: 'in', value: [...OPEN_REPORT_STATUSES] },
      { field: 'deadline', op: 'lte', value: addDays(today(), DEADLINE_SOON_DAYS) },
    ],
  },
  {
    key: 'severe',
    objectKey: 'finding',
    label: 'Critical・High の所見',
    filters: () => [
      { field: 'severity', op: 'in', value: ['critical', 'high'] },
      { field: 'status', op: 'in', value: ['triage', 'confirmed', 'reported'] },
    ],
  },
];
