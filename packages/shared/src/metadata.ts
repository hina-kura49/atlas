// オブジェクトと項目の定義。標準のオブジェクトもユーザーが足すオブジェクトも同じ形で扱う。

export const FIELD_TYPES = [
  'text',
  'longText',
  'number',
  'boolean',
  'date',
  'select',
  'multiSelect',
  'user',
  'relation',
  'url',
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export const TONES = ['gray', 'violet', 'blue', 'green', 'amber', 'orange', 'red'] as const;
export type Tone = (typeof TONES)[number];

export type SelectOption = { value: string; label: string; tone: Tone };

export type FieldConfig = {
  options?: SelectOption[];
  relationObject?: string;
};

export type FieldDefinition = {
  key: string;
  label: string;
  type: FieldType;
  config: FieldConfig;
  required: boolean;
  isStandard: boolean;
  position: number;
};

export type ObjectDefinition = {
  key: string;
  labelSingular: string;
  labelPlural: string;
  prefix: string;
  icon: string;
  titleField: string;
  // 一覧で行をまとめる select 項目
  groupField: string | null;
  isStandard: boolean;
  position: number;
  fields: FieldDefinition[];
};

export const KEY_PATTERN = /^[a-z][a-zA-Z0-9]{0,39}$/;
export const PREFIX_PATTERN = /^[A-Z]{2,5}$/;

const option = (value: string, label: string, tone: Tone): SelectOption => ({ value, label, tone });

export const SEVERITY_OPTIONS = [
  option('critical', 'Critical', 'red'),
  option('high', 'High', 'orange'),
  option('medium', 'Medium', 'amber'),
  option('low', 'Low', 'violet'),
  option('info', 'Info', 'gray'),
];

export const PRIORITY_OPTIONS = [
  option('urgent', '緊急', 'red'),
  option('high', '高', 'orange'),
  option('medium', '中', 'amber'),
  option('low', '低', 'violet'),
  option('none', 'なし', 'gray'),
];

// 図版は reflex-design の svg/devices と svg/boards の名前に合わせる
export const DEVICE_KIND_OPTIONS = [
  option('router', 'ルーター', 'violet'),
  option('ip-camera', 'IP カメラ', 'violet'),
  option('smart-lock', 'スマートロック', 'violet'),
  option('smart-speaker', 'スマートスピーカー', 'violet'),
  option('car-ecu', '車載 ECU', 'violet'),
  option('ev-charger', 'EV 充電器', 'violet'),
  option('drone', 'ドローン', 'violet'),
  option('robot-arm', '産業ロボット', 'violet'),
  option('medical-device', '医療機器', 'violet'),
  option('wearable', 'ウェアラブル', 'violet'),
  option('smartphone', 'スマートフォン', 'violet'),
  option('pcb', 'その他の基板', 'gray'),
];

export const INTERFACE_OPTIONS = ['UART', 'JTAG', 'SWD', 'SPI', 'I2C', 'eMMC', 'USB', 'Ethernet', 'Wi-Fi', 'BLE', 'CAN', 'Cellular'].map(
  (name) => option(name, name, 'blue'),
);

export const ATTACK_SURFACE_OPTIONS = [
  option('debug', 'デバッグ端子', 'violet'),
  option('boot', 'ブートチェーン', 'violet'),
  option('firmware', 'ファームウェア', 'violet'),
  option('storage', 'ストレージ', 'violet'),
  option('network', 'ネットワーク', 'blue'),
  option('wireless', '無線', 'blue'),
  option('web', 'Web 管理画面', 'blue'),
  option('cloud', 'クラウド連携', 'blue'),
  option('mobile', 'モバイルアプリ', 'blue'),
  option('physical', '物理・サイドチャネル', 'orange'),
  option('crypto', '暗号・鍵管理', 'orange'),
];

export const REPORT_STATUS_OPTIONS: SelectOption[] = [
  option('candidate', '候補', 'gray'),
  option('reported', '返事待ち', 'amber'),
  option('accepted', '認定済み', 'violet'),
  option('fixed', '修正済み', 'blue'),
  option('published', '公開済み', 'green'),
  option('closed', '終了', 'gray'),
];

export const CHANNEL_OPTIONS: SelectOption[] = [
  option('vendor-psirt', 'メーカーの窓口（PSIRT）', 'violet'),
  option('jpcert', 'JPCERT/CC', 'violet'),
  option('github-pvr', 'GitHub PVR', 'blue'),
  option('email', 'メール', 'blue'),
  option('gitlab', 'GitLab の非公開の課題', 'blue'),
  option('bug-bounty', 'バグバウンティ', 'orange'),
  option('mitre', 'MITRE', 'gray'),
  option('other', 'その他', 'gray'),
];

type StandardField = Omit<FieldDefinition, 'isStandard' | 'position'>;
const field = (key: string, label: string, type: FieldType, extra: Partial<StandardField> = {}): StandardField => ({
  key,
  label,
  type,
  config: {},
  required: false,
  ...extra,
});

type StandardObject = Omit<ObjectDefinition, 'isStandard' | 'position' | 'fields'> & { fields: StandardField[] };

export const STANDARD_OBJECTS: StandardObject[] = [
  {
    key: 'project',
    labelSingular: '案件',
    labelPlural: '案件',
    prefix: 'PRJ',
    icon: 'briefcase',
    titleField: 'name',
    groupField: 'status',
    fields: [
      field('name', '案件名', 'text', { required: true }),
      field('status', '状態', 'select', {
        config: {
          options: [
            option('proposal', '提案', 'gray'),
            option('active', '診断中', 'violet'),
            option('reporting', '報告書作成', 'amber'),
            option('done', '完了', 'green'),
          ],
        },
      }),
      field('client', '依頼元', 'text'),
      field('lead', '担当', 'user'),
      field('startDate', '開始日', 'date'),
      field('endDate', '終了日', 'date'),
      field('scope', '範囲・前提', 'longText'),
    ],
  },
  {
    key: 'target',
    labelSingular: '対象機器',
    labelPlural: '対象機器',
    prefix: 'DEV',
    icon: 'cpu',
    titleField: 'name',
    groupField: 'kind',
    fields: [
      field('name', '名前', 'text', { required: true }),
      field('kind', '種類', 'select', { config: { options: DEVICE_KIND_OPTIONS } }),
      field('project', '案件', 'relation', { config: { relationObject: 'project' } }),
      field('vendor', 'メーカー', 'text'),
      field('model', '型番', 'text'),
      field('firmwareVersion', 'ファームウェアの版', 'text'),
      field('interfaces', '口・通信', 'multiSelect', { config: { options: INTERFACE_OPTIONS } }),
      field('notes', 'メモ', 'longText'),
    ],
  },
  {
    key: 'finding',
    labelSingular: '所見',
    labelPlural: '所見',
    prefix: 'FND',
    icon: 'bug',
    titleField: 'title',
    groupField: 'status',
    fields: [
      field('title', '題名', 'text', { required: true }),
      field('status', '状態', 'select', {
        config: {
          options: [
            option('triage', '未確認', 'gray'),
            option('confirmed', '再現済み', 'violet'),
            option('reported', '報告済み', 'blue'),
            option('fixed', '修正済み', 'green'),
            option('wontfix', '対象外', 'gray'),
          ],
        },
      }),
      field('severity', '深刻度', 'select', { config: { options: SEVERITY_OPTIONS } }),
      field('project', '案件', 'relation', { config: { relationObject: 'project' } }),
      field('target', '対象機器', 'relation', { config: { relationObject: 'target' } }),
      field('surface', '攻撃面', 'multiSelect', { config: { options: ATTACK_SURFACE_OPTIONS } }),
      field('owner', '担当', 'user'),
      field('cvss', 'CVSS ベクトル', 'text'),
      field('cwe', 'CWE', 'text'),
      field('cve', 'CVE', 'text'),
      field('disclosure', '開示', 'select', {
        config: {
          options: [
            option('none', '未連絡', 'gray'),
            option('contacted', '連絡済み', 'amber'),
            option('coordinating', '調整中', 'violet'),
            option('published', '公開済み', 'green'),
          ],
        },
      }),
      field('description', '内容', 'longText'),
      field('reproduction', '再現手順', 'longText'),
      field('remediation', '対策', 'longText'),
    ],
  },
  {
    key: 'task',
    labelSingular: '作業',
    labelPlural: '作業',
    prefix: 'TSK',
    icon: 'check',
    titleField: 'title',
    groupField: 'status',
    fields: [
      field('title', '題名', 'text', { required: true }),
      field('status', '状態', 'select', {
        config: {
          options: [
            option('backlog', 'バックログ', 'gray'),
            option('todo', '未着手', 'gray'),
            option('inProgress', '進行中', 'amber'),
            option('review', '確認待ち', 'violet'),
            option('done', '完了', 'green'),
          ],
        },
      }),
      field('priority', '優先度', 'select', { config: { options: PRIORITY_OPTIONS } }),
      field('assignee', '担当', 'user'),
      field('project', '案件', 'relation', { config: { relationObject: 'project' } }),
      field('finding', '所見', 'relation', { config: { relationObject: 'finding' } }),
      field('target', '対象機器', 'relation', { config: { relationObject: 'target' } }),
      field('dueDate', '期限', 'date'),
      field('description', '内容', 'longText'),
    ],
  },
  {
    key: 'report',
    labelSingular: '報告',
    labelPlural: '報告',
    prefix: 'RPT',
    icon: 'send',
    titleField: 'title',
    groupField: 'status',
    fields: [
      field('title', '呼び名', 'text', { required: true }),
      field('status', '状態', 'select', { config: { options: REPORT_STATUS_OPTIONS } }),
      field('product', '製品', 'text'),
      field('vendor', '報告先', 'text'),
      field('channel', '経路', 'select', { config: { options: CHANNEL_OPTIONS } }),
      field('severity', '深刻度', 'select', { config: { options: SEVERITY_OPTIONS } }),
      field('reportedAt', '報告した日', 'date'),
      field('lastReplyAt', '最後のやりとり', 'date'),
      field('deadline', '公開の期限', 'date'),
      field('nextAction', '次の一手', 'text'),
      field('nextActionDue', '次の一手の期限', 'date'),
      field('assignee', '担当', 'user'),
      field('finding', '元の所見', 'relation', { config: { relationObject: 'finding' } }),
      field('project', '案件', 'relation', { config: { relationObject: 'project' } }),
      field('ref', '相手の番号', 'text'),
      field('cve', 'CVE', 'text'),
      field('advisory', 'アドバイザリ', 'url'),
      field('fixedIn', '修正した版', 'text'),
      field('public', '公開ページに出す', 'boolean'),
      field('disclosed', '中身を公開してよい', 'boolean'),
      field('publicTitle', '公開する題名', 'text'),
      field('publicSummary', '公開する説明', 'longText'),
      field('notes', 'メモ（非公開）', 'longText'),
    ],
  },
];
