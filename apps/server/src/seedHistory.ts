import { sql } from './db.js';
import { addDays } from '@bench/shared';
import { createRecord, updateRecord } from './records.js';

// 試しのデータに「過去 3 か月の診断の流れ」を足す。ホームのグラフに形が出るようにするため。
// 日時は作ったあとで過去にずらす。乱数は決まった種で、毎回同じ形になる。

const MARKER = '産業用ゲートウェイ GW-200 診断';

const random = (() => {
  let seed = 20261212;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
})();
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

const FINDINGS = [
  ['UART のログに Wi-Fi のパスワードが平文で出る', 'debug'],
  ['JTAG が本番の基板で有効のまま', 'debug'],
  ['ブートローダーの署名検証を飛ばせる', 'boot'],
  ['ファームウェアの更新に署名がない', 'firmware'],
  ['古い BusyBox に既知の脆弱性', 'firmware'],
  ['telnetd が隠しポートで動いている', 'network'],
  ['管理画面に CSRF 対策がない', 'web'],
  ['管理画面のセッションが失効しない', 'web'],
  ['クラウドの API キーがアプリに埋め込まれている', 'mobile'],
  ['BLE のペアリングが Just Works', 'wireless'],
  ['MQTT の接続に認証がない', 'cloud'],
  ['eMMC に暗号化されていない利用者の情報', 'storage'],
  ['電圧グリッチで読み出し保護を外せる', 'physical'],
  ['乱数の種が起動時刻だけ', 'crypto'],
  ['デバッグ用のコマンドが残っている', 'debug'],
  ['SPI フラッシュの書き込み保護がない', 'storage'],
] as const;
const SEVERITIES = ['high', 'high', 'medium', 'medium', 'medium', 'low', 'low', 'info'] as const;
const TASKS = ['基板の写真を撮る', 'UART を探す', 'ファームウェアを吸い出す', 'binwalk で展開', 'Web 管理画面を診断', '所見の再現手順を書く', '依頼元と打ち合わせ', '報告書のレビュー'];

const daysAgo = (days: number, hour = 10) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hour - 9, Math.floor(random() * 60), 0, 0);
  return date;
};

const backdate = async (recordId: string, at: Date) => {
  await sql`update records set created_at = ${at}, updated_at = ${at} where id = ${recordId}`;
  await sql`update events set created_at = ${at} where record_id = ${recordId} and type = 'record.created'`;
};
// 直前の変更の出来事を、指定の日時にずらす
const backdateLastUpdate = async (recordId: string, at: Date) => {
  await sql`
    update events set created_at = ${at}
    where id = (select id from events where record_id = ${recordId} and type = 'record.updated' order by created_at desc limit 1)`;
  await sql`update records set updated_at = greatest(created_at, ${at}) where id = ${recordId}`;
};

export const seedHistory = async (workspaceId: string, userId: string): Promise<boolean> => {
  const [already] = await sql`select 1 from records where workspace_id = ${workspaceId} and object_key = 'project' and data->>'name' = ${MARKER}`;
  if (already) return false;
  const actor = { kind: 'user' as const, userId };

  const plans = [
    { name: MARKER, client: '工場オートメーション社', kind: 'pcb', start: 88, length: 30, status: 'done' },
    { name: 'スマートロック SL-5 診断', client: '住まいテック', kind: 'smart-lock', start: 60, length: 28, status: 'done' },
    { name: 'EV 充電器 EC-11 診断', client: 'モビリティ電源', kind: 'ev-charger', start: 34, length: 40, status: 'reporting' },
    { name: '見守りドローン D-2 診断', client: 'スカイ点検', kind: 'drone', start: 14, length: 30, status: 'active' },
  ] as const;

  for (const plan of plans) {
    const startAt = daysAgo(plan.start);
    const project = await createRecord(workspaceId, 'project', {
      name: plan.name, status: plan.status, client: plan.client, lead: userId,
      startDate: startAt.toISOString().slice(0, 10), endDate: daysAgo(plan.start - plan.length).toISOString().slice(0, 10),
    }, actor);
    await backdate(project.id, startAt);
    const target = await createRecord(workspaceId, 'target', {
      name: `${plan.name.replace(/ 診断$/, '')} 本体`, kind: plan.kind, project: project.id, vendor: plan.client, interfaces: ['UART', 'Wi-Fi'],
    }, actor);
    await backdate(target.id, startAt);

    // 所見: 期間の中ほどに多く見つかり、終わりに向けて閉じていく
    const count = 6 + Math.floor(random() * 6);
    for (let index = 0; index < count; index += 1) {
      const [title, surface] = pick(FINDINGS);
      const offset = Math.floor(Math.min(plan.length, plan.start) * (0.15 + 0.7 * random()));
      const foundDay = plan.start - offset;
      if (foundDay < 0) continue;
      const finding = await createRecord(workspaceId, 'finding', {
        title, severity: pick(SEVERITIES), status: 'triage', project: project.id, target: target.id, surface: [surface],
      }, actor);
      await backdate(finding.id, daysAgo(foundDay, 9 + Math.floor(random() * 9)));
      await updateRecord(workspaceId, finding.id, { status: 'confirmed' }, actor);
      await backdateLastUpdate(finding.id, daysAgo(Math.max(foundDay - 1, 0), 15));
      const closeDay = foundDay - 3 - Math.floor(random() * 14);
      if (plan.status === 'done' || (closeDay >= 0 && random() < 0.6)) {
        await updateRecord(workspaceId, finding.id, { status: random() < 0.85 ? 'fixed' : 'wontfix' }, actor);
        await backdateLastUpdate(finding.id, daysAgo(Math.max(closeDay, 0), 11 + Math.floor(random() * 7)));
      }
    }

    // 作業: 期間の中で順に終わっていく
    for (const [index, title] of TASKS.entries()) {
      const createdDay = plan.start - Math.floor((index / TASKS.length) * Math.min(plan.length, plan.start));
      const task = await createRecord(workspaceId, 'task', {
        title, status: 'todo', priority: pick(['high', 'medium', 'medium', 'low'] as const), project: project.id, target: target.id, assignee: userId,
      }, actor);
      await backdate(task.id, daysAgo(createdDay));
      const doneDay = createdDay - 1 - Math.floor(random() * 5);
      if (doneDay >= 0 && (plan.status !== 'active' || random() < 0.5)) {
        await updateRecord(workspaceId, task.id, { status: 'done' }, actor);
        await backdateLastUpdate(task.id, daysAgo(doneDay, 17));
      }
    }
  }
  return true;
};

// 報告（開示の調整）の試し。製品も報告先も架空のもの
export const seedReports = async (workspaceId: string, userId: string): Promise<boolean> => {
  const [already] = await sql`select 1 from records where workspace_id = ${workspaceId} and object_key = 'report' limit 1`;
  if (already) return false;
  const actor = { kind: 'user' as const, userId };
  const today = new Date().toISOString().slice(0, 10);
  const ago = (days: number) => addDays(today, -days);
  const items = [
    { title: 'GW-200 の署名のない更新', product: 'GW-200 ファームウェア', vendor: '工場オートメーション社', channel: 'vendor-psirt', severity: 'high', status: 'published', reportedAt: ago(85), lastReplyAt: ago(20), cve: 'CVE-2026-0001', fixedIn: '3.2.1', public: true, disclosed: true,
      publicTitle: 'GW-200 のファームウェア更新に署名の検証がない', publicSummary: '更新の手順が署名を確かめないため、ネットワーク上の攻撃者が細工したファームウェアを入れられる。3.2.1 で修正。' },
    { title: 'SL-5 の BLE ペアリング', product: 'SL-5 スマートロック', vendor: '住まいテック', channel: 'jpcert', severity: 'high', status: 'fixed', reportedAt: ago(58), lastReplyAt: ago(6), public: true, disclosed: false, nextAction: '公開の日を相手と決める', nextActionDue: addDays(today, 2) },
    { title: 'EC-11 の管理画面の CSRF', product: 'EC-11 EV 充電器', vendor: 'モビリティ電源', channel: 'email', severity: 'medium', status: 'reported', reportedAt: ago(41), public: true, disclosed: false, nextAction: '返事がないので催促する', nextActionDue: addDays(today, 1) },
    { title: 'EC-11 の UART の root シェル', product: 'EC-11 EV 充電器', vendor: 'モビリティ電源', channel: 'email', severity: 'critical', status: 'accepted', reportedAt: ago(80), lastReplyAt: ago(12), public: true, disclosed: false },
    { title: 'D-2 の MQTT の認証なし', product: 'D-2 見守りドローン', vendor: 'スカイ点検', channel: 'vendor-psirt', severity: 'high', status: 'reported', reportedAt: ago(9), lastReplyAt: ago(3), public: false, disclosed: false, nextAction: '再現の動画を送る', nextActionDue: addDays(today, 5) },
    { title: 'RX-3000 の共通の秘密鍵', product: 'RX-3000 ルーター', vendor: 'サンプル電機', channel: 'vendor-psirt', severity: 'critical', status: 'candidate', public: false, disclosed: false, nextAction: '依頼元の了解を取ってから報告する' },
  ] as const;
  for (const item of items) {
    await createRecord(workspaceId, 'report', { ...item, assignee: userId }, actor);
  }
  await sql`
    update workspaces set public_enabled = true, public_slug = 'reflex-demo', public_title = 'Reflex Hardware Security の報告',
      public_policy = ${'## 開示の方針\n\n- 見つけた脆弱性は、まず製品の作り手に非公開で知らせます。\n- 報告から 90 日たつか、修正が出たときに、内容を公開します。\n- 利用者に急ぎの危険があるときは、相手と相談して早めることがあります。'}
    where id = ${workspaceId} and public_slug is null`;
  return true;
};

// 直接動かしたとき: 既にある試しのワークスペースに足す
if (import.meta.url === `file://${process.argv[1]}`) {
  const [workspace] = await sql<{ workspaceId: string; userId: string }[]>`
    select m.workspace_id, m.user_id from members m join users u on u.id = m.user_id
    where u.email = 'demo@reflex-bench.local' and m.role = 'owner' limit 1`;
  if (!workspace) console.log('試しのワークスペースがありません。先に pnpm db:seed を動かしてください');
  else {
    console.log((await seedHistory(workspace.workspaceId, workspace.userId)) ? '過去 3 か月の流れを足しました' : '過去の流れは既に入っています');
    console.log((await seedReports(workspace.workspaceId, workspace.userId)) ? '報告の試しを足しました' : '報告は既に入っています');
  }
  await new Promise((resolve) => setTimeout(resolve, 1000)); // 自動化の後処理を待つ
  await sql.end();
}
