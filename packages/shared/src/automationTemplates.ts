import type { AutomationInput } from './automation.js';

// 自動化のひな形。setup が無いものは 1 回押すだけで作り、URL などが要るものは編集画面に入れた状態で開く。
// 標準の種類（案件・対象機器・所見・作業）の項目だけを使う。
export type AutomationTemplate = {
  key: string;
  title: string;
  description: string;
  image: string;
  objectKeys: string[];
  setup?: string;
  input: AutomationInput;
};

const createdFinding = { type: 'event', event: 'record.created', objectKey: 'finding' } as const;
const updated = (objectKey: string) => ({ type: 'event', event: 'record.updated', objectKey }) as const;

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    key: 'critical-task',
    title: 'Critical の所見に、至急の作業を作る',
    description: 'Critical の所見ができたら、同じ案件に「至急」の作業を作り、所見にコメントを残します。',
    image: '/reflex/security/warning.svg',
    objectKeys: ['finding', 'task'],
    input: {
      name: 'Critical の所見に、至急の作業を作る',
      enabled: true,
      trigger: createdFinding,
      conditions: [{ field: 'severity', op: 'eq', value: 'critical' }],
      actions: [
        { type: 'createRecord', objectKey: 'task', data: { title: '【至急】{{record.identifier}} を再現して依頼元に一報', status: 'todo', priority: 'urgent', project: '{{record.project}}' }, linkField: 'finding' },
        { type: 'comment', body: 'Critical なので、至急の作業を作りました。' },
      ],
    },
  },
  {
    key: 'high-task',
    title: 'High の所見に、確認の作業を作る',
    description: 'High の所見ができたら、再現と影響を確かめる作業を、同じ案件に作ります。',
    image: '/reflex/security/bug.svg',
    objectKeys: ['finding', 'task'],
    input: {
      name: 'High の所見に、確認の作業を作る',
      enabled: true,
      trigger: createdFinding,
      conditions: [{ field: 'severity', op: 'eq', value: 'high' }],
      actions: [
        { type: 'createRecord', objectKey: 'task', data: { title: '{{record.identifier}} の再現と影響の確認', status: 'todo', priority: 'high', project: '{{record.project}}' }, linkField: 'finding' },
      ],
    },
  },
  {
    key: 'report-task',
    title: '再現できた所見を、報告書の作業にする',
    description: '所見が「再現済み」になったら、報告書に書く作業を作ります。',
    image: '/reflex/security/certificate.svg',
    objectKeys: ['finding', 'task'],
    input: {
      name: '再現できた所見を、報告書の作業にする',
      enabled: true,
      trigger: updated('finding'),
      conditions: [{ field: 'status', op: 'changedTo', value: 'confirmed' }],
      actions: [
        { type: 'createRecord', objectKey: 'task', data: { title: '{{record.identifier}} を報告書に書く', status: 'todo', priority: 'medium', project: '{{record.project}}' }, linkField: 'finding' },
      ],
    },
  },
  {
    key: 'retest-task',
    title: '修正済みの所見に、再試験の作業を作る',
    description: '所見が「修正済み」になったら、直ったかを確かめる再試験の作業を作ります。',
    image: '/reflex/tools/multimeter.svg',
    objectKeys: ['finding', 'task'],
    input: {
      name: '修正済みの所見に、再試験の作業を作る',
      enabled: true,
      trigger: updated('finding'),
      conditions: [{ field: 'status', op: 'changedTo', value: 'fixed' }],
      actions: [
        { type: 'createRecord', objectKey: 'task', data: { title: '{{record.identifier}} の再試験', status: 'todo', priority: 'medium', project: '{{record.project}}' }, linkField: 'finding' },
        { type: 'comment', body: '修正済みになったので、再試験の作業を作りました。' },
      ],
    },
  },
  {
    key: 'target-teardown',
    title: '対象機器を足したら、分解の作業を作る',
    description: '対象機器を登録したら、分解して口（UART・JTAG など）と攻撃面を洗い出す作業を作ります。',
    image: '/reflex/tools/soldering-iron.svg',
    objectKeys: ['target', 'task'],
    input: {
      name: '対象機器を足したら、分解の作業を作る',
      enabled: true,
      trigger: { type: 'event', event: 'record.created', objectKey: 'target' },
      conditions: [],
      actions: [
        { type: 'createRecord', objectKey: 'task', data: { title: '{{record.identifier}} を分解して、口と攻撃面を洗い出す', status: 'todo', priority: 'medium', project: '{{record.project}}' }, linkField: 'target' },
      ],
    },
  },
  {
    key: 'project-done',
    title: '案件の完了のときに、片付けを促す',
    description: '案件が「完了」になったら、残った作業と、証拠のファイルの扱いを確かめるようコメントします。',
    image: '/reflex/security/shield-lock.svg',
    objectKeys: ['project'],
    input: {
      name: '案件の完了のときに、片付けを促す',
      enabled: true,
      trigger: updated('project'),
      conditions: [{ field: 'status', op: 'changedTo', value: 'done' }],
      actions: [{ type: 'comment', body: '案件が完了になりました。終わっていない作業が残っていないか、証拠のファイルや機器の返却・消去の扱いを確かめてください。' }],
    },
  },
  {
    key: 'notify-critical',
    title: 'Critical の所見を、Slack などに知らせる',
    description: 'Critical の所見ができたら、指定した URL（Slack・Discord・Teams の受け口など）に知らせます。',
    image: '/reflex/infra/cloud.svg',
    objectKeys: ['finding'],
    setup: '知らせる先の URL を入れてください',
    input: {
      name: 'Critical の所見を知らせる',
      enabled: true,
      trigger: createdFinding,
      conditions: [{ field: 'severity', op: 'eq', value: 'critical' }],
      actions: [{ type: 'webhook', url: 'https://' }],
    },
  },
  {
    key: 'inbound-finding',
    title: '外の道具の結果から、所見を作る',
    description: 'ファームウェアを調べる道具や CI から POST された内容で、所見を作ります。受け口の URL は作ったときに出ます。',
    image: '/reflex/security/firmware-file.svg',
    objectKeys: ['finding'],
    setup: '中身の形（payload の項目名）を確かめてから作ってください',
    input: {
      name: '外の道具の結果から、所見を作る',
      enabled: true,
      trigger: { type: 'webhook' },
      conditions: [],
      actions: [{ type: 'createRecord', objectKey: 'finding', data: { title: '{{payload.title}}', severity: '{{payload.severity}}', status: 'triage', description: '{{payload.detail}}' } }],
    },
  },
];
