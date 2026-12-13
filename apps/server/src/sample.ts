import type { Lang, SampleIds } from '@bench/shared';
import { sampleIdList } from '@bench/shared';
import { HttpError } from './auth.js';
import { sql } from './db.js';
import { createRecord, deleteRecord, type Actor } from './records.js';

// 最初のチュートリアルの見本の案件。実在の会社・製品の名前は使わず、どれにも「見本」と書く。
const CONTENT = {
  ja: {
    project: {
      name: '【見本】スマートカメラ SC-1 の診断',
      status: 'active',
      client: '見本の依頼元',
      scope: 'チュートリアルの見本の案件です。自由に触って、終わったら「見本を消す」でまとめて消せます。',
    },
    target: { name: 'スマートカメラ SC-1（見本）', kind: 'ip-camera', vendor: '見本メーカー', interfaces: ['UART', 'Wi-Fi'] },
    finding: {
      title: 'UART からパスワードなしで管理者のシェルに入れる（見本）',
      status: 'triage',
      description: '基板の UART につなぐと、起動のあとにパスワードを聞かれずに管理者のシェルが開く。（見本の所見です）',
    },
    tasks: [
      { title: '基板の写真を撮る（見本）', status: 'todo' },
      { title: 'ファームウェアを吸い出す（見本）', status: 'backlog' },
    ],
  },
  en: {
    project: {
      name: '[Sample] Smart camera SC-1 assessment',
      status: 'active',
      client: 'Sample client',
      scope: 'This is the sample engagement for the tutorial. Feel free to try things; remove it all at once with “Remove sample” when you are done.',
    },
    target: { name: 'Smart camera SC-1 (sample)', kind: 'ip-camera', vendor: 'Sample vendor', interfaces: ['UART', 'Wi-Fi'] },
    finding: {
      title: 'Admin shell over UART without a password (sample)',
      status: 'triage',
      description: 'Connecting to the UART on the board opens an admin shell after boot without asking for a password. (This is a sample finding.)',
    },
    tasks: [
      { title: 'Photograph the board (sample)', status: 'todo' },
      { title: 'Dump the firmware (sample)', status: 'backlog' },
    ],
  },
} as const;

export const sampleContent = (lang: Lang) => CONTENT[lang === 'en' ? 'en' : 'ja'];

export const loadSample = async (workspaceId: string): Promise<SampleIds | null> => {
  const [row] = await sql<{ sample: SampleIds | null }[]>`select sample from workspaces where id = ${workspaceId}`;
  return row?.sample ?? null;
};

export const createSample = async (workspaceId: string, actor: Actor, lang: Lang): Promise<SampleIds> => {
  // 二重に押されても 1 つだけ作る（先に枠を取る）
  const [claimed] = await sql<{ id: string }[]>`
    update workspaces set sample = '{}'::jsonb where id = ${workspaceId} and sample is null returning id`;
  if (!claimed) throw new HttpError(409, '見本の案件はもうあります');
  try {
    const content = sampleContent(lang);
    const project = await createRecord(workspaceId, 'project', { ...content.project, lead: actor.userId }, actor);
    const target = await createRecord(workspaceId, 'target', { ...content.target, project: project.id }, actor);
    const finding = await createRecord(workspaceId, 'finding', { ...content.finding, project: project.id, target: target.id }, actor);
    const tasks = [];
    for (const task of content.tasks) {
      tasks.push((await createRecord(workspaceId, 'task', { ...task, project: project.id, finding: finding.id, priority: 'medium' }, actor)).id);
    }
    const sample: SampleIds = { project: project.id, target: target.id, finding: finding.id, tasks };
    await sql`update workspaces set sample = ${sql.json(sample as never)} where id = ${workspaceId}`;
    return sample;
  } catch (error) {
    await sql`update workspaces set sample = null where id = ${workspaceId} and sample = '{}'::jsonb`;
    throw error;
  }
};

/** 見本の記録をまとめて消す（ごみ箱へ。本人が足した記録は消さない） */
export const removeSample = async (workspaceId: string, actor: Actor): Promise<void> => {
  const sample = await loadSample(workspaceId);
  for (const id of sampleIdList(sample)) {
    await deleteRecord(workspaceId, id, actor).catch((error: unknown) => {
      if (!(error instanceof HttpError && error.status === 404)) throw error;
    });
  }
  await sql`update workspaces set sample = null where id = ${workspaceId}`;
};
