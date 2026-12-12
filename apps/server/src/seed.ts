import { randomSecret, hashPassword } from './crypto.js';
import { sql } from './db.js';
import { seedStandardObjects } from './metadata.js';
import { migrate } from './migrate.js';
import { createRecord } from './records.js';
import { seedHistory, seedReports } from './seedHistory.js';

// 開発用の試しのデータ。何度流しても、同じメールアドレスの人がいれば何もしない。
const EMAIL = 'demo@reflex-bench.local';
const PASSWORD = 'reflex-bench-demo';

await migrate();
const [exists] = await sql`select 1 from users where email = ${EMAIL}`;
if (exists) {
  console.log('試しのデータは入っています');
  await sql.end();
  process.exit(0);
}

const { userId, workspaceId } = await sql.begin(async (tx) => {
  const [user] = await tx<{ id: string }[]>`insert into users (email, name, password_hash) values (${EMAIL}, ${'Demo'}, ${await hashPassword(PASSWORD)}) returning id`;
  const [workspace] = await tx<{ id: string }[]>`insert into workspaces (name) values ('Reflex Hardware Security') returning id`;
  await tx`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
  await seedStandardObjects(tx, workspace!.id);
  return { userId: user!.id, workspaceId: workspace!.id };
});

const actor = { kind: 'user' as const, userId };
const project = await createRecord(workspaceId, 'project', {
  name: '家庭用 Wi-Fi ルーター RX-3000 診断', status: 'active', client: 'サンプル電機', lead: userId,
  startDate: '2026-12-01', endDate: '2026-12-26',
  scope: '- 対象: RX-3000（ファームウェア 1.4.2）\n- 範囲: 基板のデバッグ端子、ブートチェーン、ファームウェア、Web 管理画面\n- 破壊を伴う試験（チップの取り外し）は 1 台まで可',
}, actor);
const router = await createRecord(workspaceId, 'target', {
  name: 'RX-3000 本体', kind: 'router', project: project.id, vendor: 'サンプル電機', model: 'RX-3000', firmwareVersion: '1.4.2',
  interfaces: ['UART', 'SPI', 'Ethernet', 'Wi-Fi'],
}, actor);
await createRecord(workspaceId, 'target', {
  name: '見守りカメラ CAM-1', kind: 'ip-camera', project: project.id, vendor: 'サンプル電機', model: 'CAM-1', firmwareVersion: '2.0.0',
  interfaces: ['UART', 'Wi-Fi'],
}, actor);
const uart = await createRecord(workspaceId, 'finding', {
  title: 'UART から認証なしで root シェルに入れる', status: 'confirmed', severity: 'high', project: project.id, target: router.id,
  surface: ['debug'], owner: userId, cwe: 'CWE-306',
  description: '基板の J4（未実装のピンヘッダ）が UART で、115200 8N1。起動後に Enter を押すと、ログインなしで root のシェルが出る。',
  reproduction: '1. 基板の J4 に 3.3V の USB-UART をつなぐ\n2. `picocom -b 115200 /dev/ttyUSB0`\n3. 起動後に Enter',
}, actor);
await createRecord(workspaceId, 'finding', {
  title: 'U-Boot の環境変数で起動引数を書き換えられる', status: 'triage', severity: 'medium', project: project.id, target: router.id,
  surface: ['boot'], description: '起動の 1 秒の間にキーを押すと U-Boot のプロンプトに入れ、bootargs に init=/bin/sh を足せる。',
}, actor);
await createRecord(workspaceId, 'finding', {
  title: 'ファームウェアに共通の秘密鍵が入っている', status: 'triage', severity: 'critical', project: project.id, target: router.id,
  surface: ['firmware', 'crypto'], description: 'SPI フラッシュから吸い出した squashfs の /etc/ssl/private に、全台共通と思われる RSA の秘密鍵がある。',
}, actor);
for (const [title, status, priority] of [
  ['SPI フラッシュの吸い出し（2 回目・照合用）', 'done', 'high'],
  ['Web 管理画面の認証まわりを確認', 'inProgress', 'medium'],
  ['報告書の下書き', 'todo', 'medium'],
  ['JTAG の有無を確認', 'backlog', 'low'],
] as const) {
  await createRecord(workspaceId, 'task', { title, status, priority, project: project.id, assignee: userId }, actor);
}
await createRecord(workspaceId, 'task', { title: 'UART の所見の再現動画を撮る', status: 'todo', priority: 'high', project: project.id, finding: uart.id }, actor);

await seedHistory(workspaceId, userId);
await seedReports(workspaceId, userId);

await sql`
  insert into automations (workspace_id, name, enabled, trigger, conditions, actions, webhook_secret, created_by)
  values (${workspaceId}, 'Critical の所見には確認の作業を作る', true,
    ${sql.json({ type: 'event', event: 'record.created', objectKey: 'finding' })},
    ${sql.json([{ field: 'severity', op: 'eq', value: 'critical' }])},
    ${sql.json([
      { type: 'createRecord', objectKey: 'task', data: { title: '【至急】{{record.identifier}} を再現して依頼元に一報', status: 'todo', priority: 'urgent' }, linkField: 'finding' },
      { type: 'comment', body: 'Critical なので確認の作業を作りました。' },
    ])},
    ${randomSecret()}, ${userId})`;

await new Promise((resolve) => setTimeout(resolve, 1000)); // 自動化の後処理を待つ
console.log(`試しのデータを入れました: ${EMAIL} / ${PASSWORD}`);
await sql.end();
