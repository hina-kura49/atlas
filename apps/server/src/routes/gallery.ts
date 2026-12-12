import { automationInputSchema, GALLERY_HIDE_AFTER_REPORTS, LANGS, nonStandardKeys, stripSecrets, type AutomationInput } from '@bench/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole, requireUser } from '../auth.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { requestLang } from '../i18n/index.js';
import { assertUuid, parse } from '../validation.js';
import { createAutomation, loadAutomation } from './automation.js';

// 公開の一覧。ワークスペースの外にあり、ログインした人なら誰でも見られる。
// 載せた人の名前（メールアドレスやワークスペースは出さない）・題・説明・中身だけを見せる。

const PUBLISH_PER_DAY = 10;

const isModerator = async (userId: string): Promise<boolean> => {
  if (env.galleryModerators.size === 0) return false;
  const [user] = await sql<{ email: string }[]>`select email from users where id = ${userId}`;
  return !!user && env.galleryModerators.has(user.email.toLowerCase());
};

const itemColumns = (userId: string) => sql`
  g.id, g.title, g.description, g.lang, g.input, g.needs_setup, g.install_count, g.status, g.created_at, g.updated_at,
  u.name as author_name, g.author_id = ${userId} as mine,
  exists (select 1 from gallery_reports r where r.gallery_id = g.id and r.user_id = ${userId}) as reported_by_me`;

const loadItem = async (request: FastifyRequest, galleryId: string) => {
  const auth = requireUser(request);
  const [item] = await sql<{ id: string; input: AutomationInput; needsSetup: boolean; status: string; authorId: string }[]>`
    select id, input, needs_setup, status, author_id from gallery_automations where id = ${assertUuid(galleryId, '公開した自動化')}`;
  // 隠したものは、載せた本人と見張る人にしか見せない
  if (!item || (item.status !== 'published' && item.authorId !== auth.userId && !(await isModerator(auth.userId)))) {
    throw new HttpError(404, '公開した自動化が見つかりません');
  }
  return item;
};

const listQuery = z.object({
  q: z.string().max(100).optional(),
  lang: z.enum([...LANGS, 'all']).default('all'),
  sort: z.enum(['popular', 'new']).default('popular'),
  mine: z.enum(['0', '1']).default('0'),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const galleryRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get('/api/gallery', async (request) => {
    const auth = requireUser(request);
    const query = parse(listQuery, request.query);
    const moderator = await isModerator(auth.userId);
    const pattern = query.q?.trim() ? `%${query.q.trim().replace(/[\\%_]/g, (char) => `\\${char}`)}%` : null;
    const items = await sql`
      select ${itemColumns(auth.userId)}
      from gallery_automations g join users u on u.id = g.author_id
      where ${query.mine === '1' ? sql`g.author_id = ${auth.userId}` : moderator ? sql`true` : sql`g.status = 'published'`}
        and ${query.lang === 'all' ? sql`true` : sql`g.lang = ${query.lang}`}
        and ${pattern ? sql`(g.title ilike ${pattern} or g.description ilike ${pattern})` : sql`true`}
      order by ${query.sort === 'new' ? sql`g.created_at desc` : sql`g.install_count desc, g.created_at desc`}
      limit 61 offset ${query.offset}`;
    return { items: items.slice(0, 60), hasMore: items.length > 60, moderator };
  });

  // 載せた本人か見張る人が、一覧から下ろす
  app.delete<{ Params: { galleryId: string } }>('/api/gallery/:galleryId', async (request) => {
    const auth = requireUser(request);
    const item = await loadItem(request, request.params.galleryId);
    if (item.authorId !== auth.userId && !(await isModerator(auth.userId))) throw new HttpError(403, 'この操作の権限がありません');
    await sql`delete from gallery_automations where id = ${item.id}`;
    return { ok: true };
  });

  // 見張る人が、隠したものを戻す・隠す
  app.patch<{ Params: { galleryId: string } }>('/api/gallery/:galleryId', async (request) => {
    const auth = requireUser(request);
    if (!(await isModerator(auth.userId))) throw new HttpError(403, 'この操作の権限がありません');
    const { status } = parse(z.object({ status: z.enum(['published', 'hidden']) }), request.body);
    const item = await loadItem(request, request.params.galleryId);
    // 戻すときは、これまでの通報を消して数え直す
    if (status === 'published') await sql`delete from gallery_reports where gallery_id = ${item.id}`;
    await sql`update gallery_automations set status = ${status} where id = ${item.id}`;
    return { ok: true };
  });

  app.post<{ Params: { galleryId: string } }>('/api/gallery/:galleryId/report', async (request) => {
    const auth = requireUser(request);
    const { reason } = parse(z.object({ reason: z.string().trim().min(1).max(500) }), request.body);
    const item = await loadItem(request, request.params.galleryId);
    if (item.authorId === auth.userId) throw new HttpError(400, '自分が公開したものは通報できません');
    await sql`insert into gallery_reports (gallery_id, user_id, reason) values (${item.id}, ${auth.userId}, ${reason}) on conflict do nothing`;
    await sql`
      update gallery_automations set status = 'hidden'
      where id = ${item.id} and (select count(*) from gallery_reports where gallery_id = ${item.id}) >= ${GALLERY_HIDE_AFTER_REPORTS}`;
    return { ok: true };
  });
};

// ワークスペースの中から使うもの（載せる・入れる）
export const galleryWorkspaceRoutes = async (app: FastifyInstance): Promise<void> => {
  app.post<{ Params: { workspaceId: string; automationId: string } }>('/automations/:automationId/publish', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const auth = requireUser(request);
    const body = parse(z.object({ title: z.string().trim().min(1).max(80), description: z.string().trim().max(500).default('') }), request.body);
    const automation = await loadAutomation(workspaceId, request.params.automationId);
    const raw: AutomationInput = { name: body.title, enabled: false, trigger: automation.trigger, conditions: automation.conditions, actions: automation.actions };
    const custom = nonStandardKeys(raw);
    if (custom.length) throw new HttpError(400, '自分で足した種類や項目（{keys}）を使っている自動化は公開できません', { keys: custom.join(', ') });
    const { input, needsSetup } = stripSecrets(raw);
    const [recent] = await sql<{ count: number }[]>`
      select count(*)::int as count from gallery_automations where author_id = ${auth.userId} and created_at > now() - interval '1 day'`;
    const [existing] = await sql<{ id: string; authorId: string }[]>`
      select id, author_id from gallery_automations where source_automation_id = ${automation.id}`;
    if (existing && existing.authorId !== auth.userId) throw new HttpError(403, 'この自動化はほかの人が公開しています');
    if (!existing && recent!.count >= PUBLISH_PER_DAY) throw new HttpError(429, '公開は 1 日に {count} 件までです', { count: PUBLISH_PER_DAY });
    const [row] = await sql<{ id: string }[]>`
      insert into gallery_automations (title, description, lang, input, needs_setup, author_id, source_automation_id)
      values (${body.title}, ${body.description}, ${requestLang(request)}, ${sql.json(input as never)}, ${needsSetup}, ${auth.userId}, ${automation.id})
      on conflict (source_automation_id) do update set title = excluded.title, description = excluded.description, lang = excluded.lang,
        input = excluded.input, needs_setup = excluded.needs_setup, updated_at = now()
      returning id`;
    return { id: row!.id };
  });

  // 入れる。中身を変えずに入れるときは止めた状態で。送り先などを入れて変えたときは、その中身で作る
  app.post<{ Params: { workspaceId: string; galleryId: string } }>('/gallery/:galleryId/install', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const auth = requireUser(request);
    const body = parse(z.object({ input: automationInputSchema.optional() }), request.body ?? {});
    const item = await loadItem(request, request.params.galleryId);
    if (item.status !== 'published') throw new HttpError(404, '公開した自動化が見つかりません');
    if (!body.input && item.needsSetup) throw new HttpError(400, '送り先の URL を入れてから使ってください');
    const input = body.input ?? { ...item.input, enabled: false };
    const created = await createAutomation(workspaceId, auth.userId, input);
    const inserted = await sql`
      insert into gallery_installs (gallery_id, workspace_id) values (${item.id}, ${workspaceId}) on conflict do nothing returning gallery_id`;
    if (inserted.length) await sql`update gallery_automations set install_count = install_count + 1 where id = ${item.id}`;
    return created;
  });
};
