import type { FastifyInstance } from 'fastify';
import { LANGS } from '@bench/shared';
import { z } from 'zod';
import { createSession, destroySession, HttpError, requireUser } from '../auth.js';
import { hashPassword, hashToken, verifyPassword } from '../crypto.js';
import { sql } from '../db.js';
import { seedStandardObjects } from '../metadata.js';
import { env } from '../env.js';
import { imageSchema } from '../images.js';
import { parse } from '../validation.js';
import { isOperator } from './access.js';

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10, 'パスワードは 10 文字以上にしてください').max(200),
});

// ログイン（メールアドレスごと）と登録（接続元ごと）の試行を 15 分に 10 回までにする
const attempts = new Map<string, { count: number; resetAt: number }>();
export const checkRate = (key: string): void => {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + 15 * 60 * 1000 });
    return;
  }
  entry.count += 1;
  if (entry.count > 10) throw new HttpError(429, 'しばらく待ってからやり直してください');
};

// 存在しないメールアドレスでも同じだけ時間をかけ、登録の有無を応答時間から推測させない
const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

export const authRoutes = async (app: FastifyInstance): Promise<void> => {
  // 登録は申し込み制。承認のリンク（code）か、ワークスペースへの招待（invite）があるときだけ受け付ける
  app.post('/api/auth/signup', async (request, reply) => {
    const body = parse(
      credentials.extend({
        name: z.string().trim().min(1).max(80),
        workspaceName: z.string().trim().min(1).max(80).optional(),
        code: z.string().max(200).optional(),
        invite: z.string().max(200).optional(),
      }),
      request.body,
    );
    checkRate(`signup:${request.ip}`);
    // 運営のアドレスだけは、申し込みなしで作れる（最初の運営のアカウントを作るため）
    if (!body.code && !body.invite && !env.openSignup && !env.operators.has(body.email)) throw new HttpError(403, 'いまは申し込み制です。先行利用を申し込んでください');
    if (!body.invite && !body.workspaceName) throw new HttpError(400, 'チーム・会社の名前を入れてください');
    const passwordHash = await hashPassword(body.password);
    const result = await sql.begin(async (tx) => {
      if (body.code) {
        const [access] = await tx<{ email: string }[]>`
          update access_requests set used_at = now()
          where code_hash = ${hashToken(body.code)} and status = 'approved' and used_at is null and code_expires_at > now()
          returning email`;
        if (!access) throw new HttpError(404, '登録のリンクが見つからないか、期限が切れています');
        if (access.email.toLowerCase() !== body.email) throw new HttpError(400, '申し込みのときのメールアドレスで登録してください');
      }
      let invited: { workspaceId: string; role: string } | undefined;
      if (body.invite) {
        [invited] = await tx<{ workspaceId: string; role: string }[]>`
          update invites set used_at = now()
          where token_hash = ${hashToken(body.invite)} and used_at is null and expires_at > now()
          returning workspace_id, role`;
        if (!invited) throw new HttpError(404, '招待が見つからないか、期限が切れています');
      }
      const [exists] = await tx`select 1 from users where email = ${body.email}`;
      if (exists) throw new HttpError(409, 'このメールアドレスは登録済みです');
      const [user] = await tx<{ id: string }[]>`
        insert into users (email, name, password_hash) values (${body.email}, ${body.name}, ${passwordHash}) returning id`;
      if (invited) {
        await tx`insert into members (workspace_id, user_id, role) values (${invited.workspaceId}, ${user!.id}, ${invited.role})`;
        return { userId: user!.id, workspaceId: invited.workspaceId };
      }
      const [workspace] = await tx<{ id: string }[]>`insert into workspaces (name) values (${body.workspaceName!}) returning id`;
      await tx`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${user!.id}, 'owner')`;
      await seedStandardObjects(tx, workspace!.id);
      return { userId: user!.id, workspaceId: workspace!.id };
    });
    await createSession(reply, result.userId);
    return { ok: true, workspaceId: result.workspaceId };
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = parse(credentials.extend({ password: z.string().min(1).max(200) }), request.body);
    checkRate(`${body.email}`);
    const [user] = await sql<{ id: string; passwordHash: string }[]>`select id, password_hash from users where email = ${body.email}`;
    const valid = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !valid) throw new HttpError(401, 'メールアドレスかパスワードが違います');
    await createSession(reply, user.id);
    return { ok: true };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    await destroySession(request, reply);
    return { ok: true };
  });

  // ログイン中の人が、新しいワークスペースを作る（Linear のように何個でも。ただし作りすぎは止める）
  app.post('/api/workspaces', async (request) => {
    const auth = requireUser(request);
    const { name } = parse(z.object({ name: z.string().trim().min(1, '名前を入れてください').max(80) }), request.body);
    const [owned] = await sql<{ count: number }[]>`select count(*)::int as count from members where user_id = ${auth.userId} and role = 'owner'`;
    if ((owned?.count ?? 0) >= 20) throw new HttpError(400, '持ち主になれるワークスペースは 20 個までです');
    const workspaceId = await sql.begin(async (tx) => {
      const [workspace] = await tx<{ id: string }[]>`insert into workspaces (name) values (${name}) returning id`;
      await tx`insert into members (workspace_id, user_id, role) values (${workspace!.id}, ${auth.userId}, 'owner')`;
      await seedStandardObjects(tx, workspace!.id);
      return workspace!.id;
    });
    return { workspaceId };
  });

  // 本人の名前とアイコン
  app.patch('/api/me', async (request) => {
    const auth = requireUser(request);
    const body = parse(z.object({ name: z.string().trim().min(1, '名前を入れてください').max(80).optional(), avatar: imageSchema.optional(), locale: z.enum(LANGS).nullable().optional() }), request.body);
    if (body.name !== undefined) await sql`update users set name = ${body.name} where id = ${auth.userId}`;
    if (body.avatar !== undefined) await sql`update users set avatar = ${body.avatar} where id = ${auth.userId}`;
    if (body.locale !== undefined) await sql`update users set locale = ${body.locale} where id = ${auth.userId}`;
    return { ok: true };
  });

  // パスワードの変更。いまのパスワードを確かめ、ほかの端末のログインは切る
  app.post('/api/me/password', async (request, reply) => {
    const auth = requireUser(request);
    const body = parse(z.object({ current: z.string().min(1).max(200), next: credentials.shape.password }), request.body);
    checkRate(`password:${auth.userId}`);
    const [user] = await sql<{ passwordHash: string }[]>`select password_hash from users where id = ${auth.userId}`;
    if (!user || !(await verifyPassword(body.current, user.passwordHash))) throw new HttpError(400, 'いまのパスワードが違います');
    await sql`update users set password_hash = ${await hashPassword(body.next)} where id = ${auth.userId}`;
    await sql`delete from sessions where user_id = ${auth.userId}`;
    await createSession(reply, auth.userId);
    return { ok: true };
  });

  app.get('/api/me', async (request) => {
    const auth = requireUser(request);
    const [user] = await sql<{ id: string; email: string; name: string; avatar: string | null; locale: string | null }[]>`select id, email, name, avatar, locale from users where id = ${auth.userId}`;
    const workspaces = await sql<{ id: string; name: string; role: string; icon: string | null; color: string | null }[]>`
      select w.id, w.name, w.icon, w.color, m.role from members m join workspaces w on w.id = m.workspace_id
      where m.user_id = ${auth.userId}
      order by m.created_at`;
    return { user, workspaces, operator: await isOperator(auth.userId) };
  });

  app.get<{ Params: { token: string } }>('/api/invites/:token', async (request) => {
    const [invite] = await sql<{ workspaceName: string; role: string }[]>`
      select w.name as workspace_name, i.role from invites i join workspaces w on w.id = i.workspace_id
      where i.token_hash = ${hashToken(request.params.token)} and i.used_at is null and i.expires_at > now()`;
    if (!invite) throw new HttpError(404, '招待が見つからないか、期限が切れています');
    return invite;
  });

  app.post<{ Params: { token: string } }>('/api/invites/:token/accept', async (request) => {
    const auth = requireUser(request);
    const workspaceId = await sql.begin(async (tx) => {
      const [invite] = await tx<{ id: string; workspaceId: string; role: string }[]>`
        update invites set used_at = now()
        where token_hash = ${hashToken(request.params.token)} and used_at is null and expires_at > now()
        returning id, workspace_id, role`;
      if (!invite) throw new HttpError(404, '招待が見つからないか、期限が切れています');
      await tx`
        insert into members (workspace_id, user_id, role) values (${invite.workspaceId}, ${auth.userId}, ${invite.role})
        on conflict (workspace_id, user_id) do nothing`;
      return invite.workspaceId;
    });
    return { workspaceId };
  });
};
