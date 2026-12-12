import { sql } from './db.js';
import { createRecord, updateRecord } from './records.js';

// 試しのデータに「過去 3 か月の診断の流れ」を足す。ホームのグラフに形が出るようにするため。
// 日時は作ったあとで過去にずらす。乱数は決まった種で、毎回同じ形になる。

// 過去の流れに使う文面。言語ごとに用意する（英語は seedEn.ts）。並びと数は言語で揃える
export type HistoryContent = {
  plans: readonly {
    name: string; targetName: string; client: string; kind: string; start: number; length: number; status: string;
  }[];
  findings: readonly (readonly [title: string, surface: string])[];
  tasks: readonly string[];
};

export const HISTORY_JA: HistoryContent = {
  plans: [
    { name: '産業用ゲートウェイ GW-200 診断', targetName: '産業用ゲートウェイ GW-200 本体', client: '工場オートメーション社', kind: 'pcb', start: 88, length: 30, status: 'done' },
    { name: 'スマートロック SL-5 診断', targetName: 'スマートロック SL-5 本体', client: '住まいテック', kind: 'smart-lock', start: 60, length: 28, status: 'done' },
    { name: 'EV 充電器 EC-11 診断', targetName: 'EV 充電器 EC-11 本体', client: 'モビリティ電源', kind: 'ev-charger', start: 34, length: 40, status: 'reporting' },
    { name: '見守りドローン D-2 診断', targetName: '見守りドローン D-2 本体', client: 'スカイ点検', kind: 'drone', start: 14, length: 30, status: 'active' },
  ],
  findings: [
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
  ],
  tasks: ['基板の写真を撮る', 'UART を探す', 'ファームウェアを吸い出す', 'binwalk で展開', 'Web 管理画面を診断', '所見の再現手順を書く', '依頼元と打ち合わせ', '報告書のレビュー'],
};

const SEVERITIES = ['high', 'high', 'medium', 'medium', 'medium', 'low', 'low', 'info'] as const;

// 決まった種の乱数。呼ぶたびに作り直すので、言語が違っても同じ形になる
const makeRandom = () => {
  let seed = 20261212;
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
};

const makeDaysAgo = (random: () => number) => (days: number, hour = 10) => {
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

export const seedHistory = async (workspaceId: string, userId: string, content: HistoryContent = HISTORY_JA): Promise<boolean> => {
  const marker = content.plans[0]!.name;
  const [already] = await sql`select 1 from records where workspace_id = ${workspaceId} and object_key = 'project' and data->>'name' = ${marker}`;
  if (already) return false;
  const actor = { kind: 'user' as const, userId };
  const random = makeRandom();
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const daysAgo = makeDaysAgo(random);
  const { plans, findings: FINDINGS, tasks: TASKS } = content;

  for (const plan of plans) {
    const startAt = daysAgo(plan.start);
    const project = await createRecord(workspaceId, 'project', {
      name: plan.name, status: plan.status, client: plan.client, lead: userId,
      startDate: startAt.toISOString().slice(0, 10), endDate: daysAgo(plan.start - plan.length).toISOString().slice(0, 10),
    }, actor);
    await backdate(project.id, startAt);
    const target = await createRecord(workspaceId, 'target', {
      name: plan.targetName, kind: plan.kind, project: project.id, vendor: plan.client, interfaces: ['UART', 'Wi-Fi'],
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
// 直接動かしたとき: 既にある試しのワークスペースに足す
if (import.meta.url === `file://${process.argv[1]}`) {
  const [workspace] = await sql<{ workspaceId: string; userId: string }[]>`
    select m.workspace_id, m.user_id from members m join users u on u.id = m.user_id
    where u.email = 'demo@reflex-bench.local' and m.role = 'owner' limit 1`;
  if (!workspace) console.log('試しのワークスペースがありません。先に pnpm db:seed を動かしてください');
  else {
    console.log((await seedHistory(workspace.workspaceId, workspace.userId)) ? '過去 3 か月の流れを足しました' : '過去の流れは既に入っています');
  }
  await new Promise((resolve) => setTimeout(resolve, 1000)); // 自動化の後処理を待つ
  await sql.end();
}
