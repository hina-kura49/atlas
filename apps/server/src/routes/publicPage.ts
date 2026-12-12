import { PUBLIC_REPORT_STATUSES, type PublicPage, type PublicReport } from '@bench/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError, requireRole } from '../auth.js';
import { sql } from '../db.js';
import { parse } from '../validation.js';

type WorkspaceParams = { workspaceId: string };

const RESERVED = new Set(['api', 'admin', 'app', 'login', 'signup', 'settings', 'public', 'www', 'reflex', 'bench']);
const settingsSchema = z.object({
  enabled: z.boolean(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'URL の名前は 3〜40 文字の英小文字・数字・ハイフンで')
    .refine((value) => !RESERVED.has(value), 'その名前は使えません')
    .nullable(),
  title: z.string().trim().max(120),
  policy: z.string().max(20_000),
});

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

// 公開ページの設定（ワークスペースの中）
export const publicSettingsRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams }>('/public-page', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const [row] = await sql`select public_enabled as enabled, public_slug as slug, public_title as title, public_policy as policy from workspaces where id = ${workspaceId}`;
    return row;
  });

  app.put<{ Params: WorkspaceParams }>('/public-page', async (request) => {
    const { workspaceId } = requireRole(request, 'admin');
    const input = parse(settingsSchema, request.body);
    if (input.enabled && !input.slug) throw new HttpError(400, '公開するには URL の名前が要ります');
    try {
      await sql`
        update workspaces set public_enabled = ${input.enabled}, public_slug = ${input.slug}, public_title = ${input.title}, public_policy = ${input.policy}
        where id = ${workspaceId}`;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw new HttpError(409, 'その URL の名前は使われています');
      throw error;
    }
    return { ok: true };
  });
};

// 公開ページ（ログインなし）。出してよい項目だけを、ここで選んで返す
export const publicPageRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: { slug: string } }>('/api/public/:slug', async (request, reply) => {
    const slug = request.params.slug.toLowerCase();
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) throw new HttpError(404, '見つかりません');
    const [workspace] = await sql<{ id: string; name: string; title: string; policy: string }[]>`
      select id, name, public_title as title, public_policy as policy from workspaces where public_slug = ${slug} and public_enabled`;
    if (!workspace) throw new HttpError(404, '見つかりません');
    const [object] = await sql<{ prefix: string }[]>`select prefix from object_definitions where workspace_id = ${workspace.id} and key = 'report' and is_standard`;
    const rows = object
      ? await sql<{ number: number; data: Record<string, unknown> }[]>`
          select number, data from records
          where workspace_id = ${workspace.id} and object_key = 'report' and deleted_at is null
            and data->>'public' = 'true' and data->>'status' = any(${[...PUBLIC_REPORT_STATUSES]})
          order by data->>'reportedAt' desc nulls last, number desc`
      : [];
    const reports: PublicReport[] = rows.map(({ number, data }) => {
      const disclosed = data.disclosed === true;
      return {
        identifier: `${object!.prefix}-${number}`,
        product: text(data.product),
        vendor: text(data.vendor),
        status: String(data.status),
        reportedAt: text(data.reportedAt),
        disclosed,
        title: disclosed ? text(data.publicTitle) : null,
        summary: disclosed ? text(data.publicSummary) : null,
        severity: disclosed ? text(data.severity) : null,
        cve: disclosed ? text(data.cve) : null,
        advisory: disclosed && typeof data.advisory === 'string' && /^https?:\/\//.test(data.advisory) ? data.advisory : null,
        fixedIn: disclosed ? text(data.fixedIn) : null,
      };
    });
    reply.header('cache-control', 'public, max-age=60');
    const page: PublicPage = { title: workspace.title || workspace.name, policy: workspace.policy, reports };
    return page;
  });
};
