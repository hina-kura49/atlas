import { galleryRoutes, galleryWorkspaceRoutes } from './routes/gallery.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { purgeExpired } from './trash.js';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { STANDARD_EN } from '@bench/shared';
import Fastify, { type FastifyError } from 'fastify';
import { HttpError, resolveAuth, resolveMember } from './auth.js';
import { requestLang, st } from './i18n/index.js';
import { env } from './env.js';
import { syncStandardObjects } from './metadata.js';
import { migrate } from './migrate.js';
import { accessRoutes } from './routes/access.js';
import { authRoutes } from './routes/auth.js';
import { runDueSchedules } from './automation/engine.js';
import { automationRoutes, inboundHookRoutes } from './routes/automation.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { mcpRoutes, mcpTokenRoutes } from './routes/mcp.js';
import { recordRoutes } from './routes/records.js';
import { sampleRoutes } from './routes/sample.js';
import { workspaceRoutes } from './routes/workspace.js';
import { assertUuid } from './validation.js';

export const buildApp = async () => {
  const app = Fastify({ logger: { level: env.production ? 'info' : 'warn' }, bodyLimit: 2 * 1024 * 1024, trustProxy: env.production });
  await app.register(cookie);
  await app.register(multipart);

  app.decorateRequest('auth', null);
  app.decorateRequest('member', null);

  app.addHook('onSend', async (_request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'same-origin');
    reply.header('x-frame-options', 'DENY');
  });

  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    const lang = requestLang(request);
    if (error instanceof HttpError) {
      // 標準の項目の名前（{label}）も、言語に合わせて出す
      const label = error.vars?.label;
      const vars = lang === 'en' && typeof label === 'string' ? { ...error.vars, label: STANDARD_EN[label] ?? label } : error.vars;
      return reply.code(error.status).send({ error: error.prefix + st(lang, error.template, vars) });
    }
    if ('statusCode' in error && error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: st(lang, error.message) });
    }
    request.log.error(error);
    return reply.code(500).send({ error: st(lang, 'サーバーで問題が起きました') });
  });

  app.get('/api/health', async () => ({ ok: true }));

  await app.register(mcpRoutes);
  await app.register(async (api) => {
    api.addHook('onRequest', resolveAuth);
    await api.register(authRoutes);
    await api.register(accessRoutes);
    await api.register(inboundHookRoutes);
    await api.register(galleryRoutes);
    await api.register(
      async (scoped) => {
        scoped.addHook('preHandler', async (request) => {
          const { workspaceId } = request.params as { workspaceId: string };
          await resolveMember(request, assertUuid(workspaceId, 'ワークスペース'));
        });
        await scoped.register(workspaceRoutes);
        await scoped.register(recordRoutes);
        await scoped.register(sampleRoutes);
        await scoped.register(automationRoutes);
        await scoped.register(galleryWorkspaceRoutes);
        await scoped.register(dashboardRoutes);
        await scoped.register(mcpTokenRoutes);
      },
      { prefix: '/api/w/:workspaceId' },
    );
  });

  // 本番では画面のビルドも同じサーバーから配る
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: st(requestLang(request), '見つかりません') });
      return reply.sendFile('index.html');
    });
  }
  return app;
};

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await migrate();
  await syncStandardObjects();
  const app = await buildApp();
  await app.listen({ port: env.port, host: env.production ? '0.0.0.0' : '127.0.0.1' });
  console.log(`Reflex Atlas サーバー: http://localhost:${env.port}`);
  // 定期のきっかけを 1 分ごとに見る
  setInterval(() => void runDueSchedules().catch((error) => console.error('定期の自動化で失敗', error)), 60_000);
  // ゴミ箱で期限（30 日）を過ぎた記録を、起動時と 1 時間ごとに完全に消す
  const sweepTrash = () => void purgeExpired().then((count) => count && console.log(`ゴミ箱から ${count} 件を完全に消しました`)).catch((error) => console.error('ゴミ箱の片付けで失敗', error));
  sweepTrash();
  setInterval(sweepTrash, 3_600_000);
}
