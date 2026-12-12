import { randomSecret, hashPassword } from './crypto.js';
import { sql } from './db.js';
import { seedStandardObjects } from './metadata.js';
import { migrate } from './migrate.js';
import { createRecord } from './records.js';
import { seedHistory, type HistoryContent } from './seedHistory.js';

// 試しのアカウントを作る共通の流れ。並び・状態・深刻度・日付・つながりは言語で同じにし、文面だけを差し替える。
// 日本語は seed.ts、英語は seedEn.ts。

export const DEMO_PASSWORD = 'reflex-bench-demo';

type DeviceContent = { name: string; vendor: string };

export type DemoContent = {
  email: string;
  // 画面の言語。null のときはブラウザの言語に合わせる
  locale: 'ja' | 'en' | null;
  project: { name: string; client: string; scope: string };
  router: DeviceContent;
  camera: DeviceContent;
  uartFinding: { title: string; description: string; reproduction: string };
  ubootFinding: { title: string; description: string };
  keyFinding: { title: string; description: string };
  // 担当つきの 4 つの作業（完了・進行中・未着手・後で の順）
  tasks: readonly [string, string, string, string];
  uartVideoTask: string;
  automation: { name: string; taskTitle: string; comment: string };
  history: HistoryContent;
};

export const runDemoSeed = async (content: DemoContent) => {
  const EMAIL = content.email;
  const PASSWORD = DEMO_PASSWORD;

  await migrate();
  const [exists] = await sql`select 1 from users where email = ${EMAIL}`;
  if (exists) {
    console.log('試しのデータは入っています');
    await sql.end();
    process.exit(0);
  }

  const { userId, workspaceId } = await sql.begin(async (tx) => {
    const [user] = await tx<{ id: string }[]>`insert into users (email, name, password_hash, locale) values (${EMAIL}, ${'Demo'}, ${await hashPassword(PASSWORD)}, ${content.locale}) returning id`;
    const [workspace] = await tx<{ id: string }[]>`insert into workspaces (name) values ('Reflex Hardware Security') returning id`;
    await tx`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
    await seedStandardObjects(tx, workspace!.id);
    return { userId: user!.id, workspaceId: workspace!.id };
  });

  const actor = { kind: 'user' as const, userId };
  const project = await createRecord(workspaceId, 'project', {
    name: content.project.name, status: 'active', client: content.project.client, lead: userId,
    startDate: '2026-12-01', endDate: '2026-12-26',
    scope: content.project.scope,
  }, actor);
  const router = await createRecord(workspaceId, 'target', {
    name: content.router.name, kind: 'router', project: project.id, vendor: content.router.vendor, model: 'RX-3000', firmwareVersion: '1.4.2',
    interfaces: ['UART', 'SPI', 'Ethernet', 'Wi-Fi'],
  }, actor);
  await createRecord(workspaceId, 'target', {
    name: content.camera.name, kind: 'ip-camera', project: project.id, vendor: content.camera.vendor, model: 'CAM-1', firmwareVersion: '2.0.0',
    interfaces: ['UART', 'Wi-Fi'],
  }, actor);
  const uart = await createRecord(workspaceId, 'finding', {
    title: content.uartFinding.title, status: 'confirmed', severity: 'high', project: project.id, target: router.id,
    surface: ['debug'], owner: userId, cwe: 'CWE-306',
    description: content.uartFinding.description,
    reproduction: content.uartFinding.reproduction,
  }, actor);
  await createRecord(workspaceId, 'finding', {
    title: content.ubootFinding.title, status: 'triage', severity: 'medium', project: project.id, target: router.id,
    surface: ['boot'], description: content.ubootFinding.description,
  }, actor);
  await createRecord(workspaceId, 'finding', {
    title: content.keyFinding.title, status: 'triage', severity: 'critical', project: project.id, target: router.id,
    surface: ['firmware', 'crypto'], description: content.keyFinding.description,
  }, actor);
  const taskShapes = [['done', 'high'], ['inProgress', 'medium'], ['todo', 'medium'], ['backlog', 'low']] as const;
  for (const [index, [status, priority]] of taskShapes.entries()) {
    await createRecord(workspaceId, 'task', { title: content.tasks[index]!, status, priority, project: project.id, assignee: userId }, actor);
  }
  await createRecord(workspaceId, 'task', { title: content.uartVideoTask, status: 'todo', priority: 'high', project: project.id, finding: uart.id }, actor);

  await seedHistory(workspaceId, userId, content.history);

  await sql`
    insert into automations (workspace_id, name, enabled, trigger, conditions, actions, webhook_secret, created_by)
    values (${workspaceId}, ${content.automation.name}, true,
      ${sql.json({ type: 'event', event: 'record.created', objectKey: 'finding' })},
      ${sql.json([{ field: 'severity', op: 'eq', value: 'critical' }])},
      ${sql.json([
        { type: 'createRecord', objectKey: 'task', data: { title: content.automation.taskTitle, status: 'todo', priority: 'urgent' }, linkField: 'finding' },
        { type: 'comment', body: content.automation.comment },
      ])},
      ${randomSecret()}, ${userId})`;

  await new Promise((resolve) => setTimeout(resolve, 1000)); // 自動化の後処理を待つ
  console.log(`試しのデータを入れました: ${EMAIL} / ${PASSWORD}`);
  await sql.end();
};
