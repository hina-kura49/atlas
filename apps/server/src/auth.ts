import type { FastifyReply, FastifyRequest } from 'fastify';
import { hashToken, newToken } from './crypto.js';
import { sql } from './db.js';
import { env } from './env.js';

export const SESSION_COOKIE = 'bench_session';
const SESSION_DAYS = 30;

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
const ROLE_RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export type AuthContext = {
  userId: string;
  via: 'session' | 'apiToken';
  // API トークンは作ったワークスペースの中だけで使える
  tokenWorkspaceId: string | null;
};

export type MemberContext = { workspaceId: string; role: Role };

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
    member: MemberContext | null;
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const createSession = async (reply: FastifyReply, userId: string): Promise<void> => {
  const { token, hash } = newToken('sess');
  await sql`insert into sessions (token_hash, user_id, expires_at) values (${hash}, ${userId}, now() + ${`${SESSION_DAYS} days`}::interval)`;
  reply.setCookie(SESSION_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: env.production,
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
};

export const destroySession = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
  const token = request.cookies[SESSION_COOKIE];
  if (token) await sql`delete from sessions where token_hash = ${hashToken(token)}`;
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
};

const MUTATING = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

// すべての /api に掛ける。ログインしていなくても通し、必要な所で requireUser を呼ぶ。
export const resolveAuth = async (request: FastifyRequest): Promise<void> => {
  request.auth = null;
  request.member = null;

  const header = request.headers.authorization;
  if (header?.startsWith('Bearer bench_')) {
    const hash = hashToken(header.slice('Bearer '.length));
    const [row] = await sql<{ userId: string; workspaceId: string }[]>`
      update api_tokens set last_used_at = now() where token_hash = ${hash}
      returning user_id, workspace_id`;
    if (!row) throw new HttpError(401, 'API トークンが正しくありません');
    request.auth = { userId: row.userId, via: 'apiToken', tokenWorkspaceId: row.workspaceId };
    return;
  }

  const token = request.cookies[SESSION_COOKIE];
  if (!token) return;
  const [row] = await sql<{ userId: string }[]>`
    select user_id from sessions where token_hash = ${hashToken(token)} and expires_at > now()`;
  if (!row) return;

  // Cookie で認証する変更の要求は、別サイトから送れない独自ヘッダーを必須にする（CSRF 対策）
  if (MUTATING.has(request.method) && request.headers['x-bench-csrf'] !== '1') {
    throw new HttpError(403, '要求の形が正しくありません');
  }
  request.auth = { userId: row.userId, via: 'session', tokenWorkspaceId: null };
};

export const requireUser = (request: FastifyRequest): AuthContext => {
  if (!request.auth) throw new HttpError(401, 'ログインしてください');
  return request.auth;
};

export const resolveMember = async (request: FastifyRequest, workspaceId: string): Promise<MemberContext> => {
  const auth = requireUser(request);
  if (auth.tokenWorkspaceId && auth.tokenWorkspaceId !== workspaceId) throw new HttpError(404, 'ワークスペースが見つかりません');
  const [row] = await sql<{ role: Role }[]>`
    select role from members where workspace_id = ${workspaceId} and user_id = ${auth.userId}`;
  // 他人のワークスペースは「無い」と答え、存在も漏らさない
  if (!row) throw new HttpError(404, 'ワークスペースが見つかりません');
  request.member = { workspaceId, role: row.role };
  return request.member;
};

export const requireRole = (request: FastifyRequest, minimum: Role): MemberContext => {
  const member = request.member;
  if (!member) throw new HttpError(404, 'ワークスペースが見つかりません');
  if (ROLE_RANK[member.role] < ROLE_RANK[minimum]) throw new HttpError(403, 'この操作の権限がありません');
  return member;
};
