import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireUser } from '../auth.js';
import { hashToken, newToken } from '../crypto.js';
import { sql } from '../db.js';
import { env } from '../env.js';
import { requestLang } from '../i18n/index.js';
import { sendMail } from '../mail.js';
import { parse } from '../validation.js';
import { checkRate } from './auth.js';

const CODE_DAYS = 14;

export const isOperator = async (userId: string): Promise<boolean> => {
  if (env.operators.size === 0) return false;
  const [user] = await sql<{ email: string }[]>`select email from users where id = ${userId}`;
  return !!user && env.operators.has(user.email.toLowerCase());
};

const requireOperator = async (userId: string): Promise<void> => {
  if (!(await isOperator(userId))) throw new HttpError(403, 'この操作の権限がありません');
};

export const accessRoutes = async (app: FastifyInstance): Promise<void> => {
  // 画面が、登録をそのまま受け付けるか（申し込み制か）を知るため
  app.get('/api/auth/config', async () => ({ openSignup: env.openSignup }));

  // 先行利用の申し込み。登録の有無が分からないよう、いつも同じ返事にする
  app.post('/api/access-requests', async (request) => {
    const body = parse(
      z.object({
        name: z.string().trim().min(1, '名前を入れてください').max(80),
        email: z.string().trim().toLowerCase().email().max(254),
        company: z.string().trim().min(1, '会社・チームの名前を入れてください').max(120),
        role: z.string().trim().max(120).default(''),
        useCase: z.string().trim().max(2000).default(''),
      }),
      request.body,
    );
    checkRate(`access:${request.ip}`);
    const lang = requestLang(request);
    const [row] = await sql<{ id: string }[]>`
      insert into access_requests (name, email, company, role, use_case, lang)
      values (${body.name}, ${body.email}, ${body.company}, ${body.role}, ${body.useCase}, ${lang})
      on conflict (lower(email)) where status = 'pending'
      do update set name = excluded.name, company = excluded.company, role = excluded.role, use_case = excluded.use_case, lang = excluded.lang, created_at = now()
      returning id`;
    if (env.accessRequestNotify && row) {
      void sendMail({
        to: env.accessRequestNotify,
        replyTo: body.email,
        subject: `[Reflex Atlas] 先行利用の申し込み: ${body.company} / ${body.name}`,
        text: [
          `お名前: ${body.name}`,
          `メールアドレス: ${body.email}`,
          `会社・チーム: ${body.company}`,
          `役割: ${body.role || '（なし）'}`,
          `言語: ${lang}`,
          '',
          '使いたいこと:',
          body.useCase || '（なし）',
          '',
          `承認する: ${env.appUrl}/ops`,
        ].join('\n'),
      });
    }
    return { ok: true };
  });

  // 承認のリンクを開いたとき、登録の画面に名前などを入れておくため
  app.get<{ Params: { code: string } }>('/api/access-codes/:code', async (request) => {
    const [row] = await sql<{ name: string; email: string; company: string }[]>`
      select name, email, company from access_requests
      where code_hash = ${hashToken(request.params.code)} and status = 'approved' and used_at is null and code_expires_at > now()`;
    if (!row) throw new HttpError(404, '登録のリンクが見つからないか、期限が切れています');
    return row;
  });

  app.get('/api/ops/access-requests', async (request) => {
    const auth = requireUser(request);
    await requireOperator(auth.userId);
    const items = await sql`
      select id, name, email, company, role, use_case, lang, status, used_at, decided_at, created_at, code_expires_at
      from access_requests order by created_at desc limit 300`;
    return { items };
  });

  app.post<{ Params: { id: string } }>('/api/ops/access-requests/:id/approve', async (request) => {
    const auth = requireUser(request);
    await requireOperator(auth.userId);
    const id = z.string().uuid().safeParse(request.params.id);
    if (!id.success) throw new HttpError(404, '見つかりません');
    const { token, hash } = newToken('acc');
    const [row] = await sql<{ name: string; email: string; lang: string }[]>`
      update access_requests
      set status = 'approved', code_hash = ${hash}, code_expires_at = now() + make_interval(days => ${CODE_DAYS}), decided_at = now()
      where id = ${id.data} and used_at is null
      returning name, email, lang`;
    if (!row) throw new HttpError(404, '見つかりません');
    return { ...row, url: `${env.appUrl}/signup?code=${token}`, expiresInDays: CODE_DAYS };
  });

  app.post<{ Params: { id: string } }>('/api/ops/access-requests/:id/reject', async (request) => {
    const auth = requireUser(request);
    await requireOperator(auth.userId);
    const id = z.string().uuid().safeParse(request.params.id);
    if (!id.success) throw new HttpError(404, '見つかりません');
    await sql`update access_requests set status = 'rejected', code_hash = null, code_expires_at = null, decided_at = now() where id = ${id.data} and used_at is null`;
    return { ok: true };
  });
};
