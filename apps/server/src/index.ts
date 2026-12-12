import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyError } from 'fastify';
import { HttpError, resolveAuth, resolveMember } from './auth.js';
import { env } from './env.js';
import { syncStandardObjects } from './metadata.js';
import { migrate } from './migrate.js';
import { authRoutes } from './routes/auth.js';
import { runDueSchedules } from './automation/engine.js';
import { automationRoutes, inboundHookRoutes } from './routes/automation.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { publicPageRoutes, publicSettingsRoutes } from './routes/publicPage.js';
import { recordRoutes } from './routes/records.js';
import { reportRoutes } from './routes/report.js';
import { runnerApiRoutes } from './routes/runnerApi.js';
import { viewRoutes } from './routes/views.js';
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
    if (error instanceof HttpError) return reply.code(error.status).send({ error: error.message });
    if ('statusCode' in error && error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    request.log.error(error);
    return reply.code(500).send({ error: 'サーバーで問題が起きました' });
  });

  app.get('/api/health', async () => ({ ok: true }));

  await app.register(async (api) => {
    api.addHook('onRequest', resolveAuth);
    await api.register(authRoutes);
    await api.register(runnerApiRoutes);
    await api.register(inboundHookRoutes);
    await api.register(publicPageRoutes);
    await api.register(
      async (scoped) => {
        scoped.addHook('preHandler', async (request) => {
          const { workspaceId } = request.params as { workspaceId: string };
          await resolveMember(request, assertUuid(workspaceId, 'ワークスペース'));
        });
        await scoped.register(workspaceRoutes);
        await scoped.register(recordRoutes);
        await scoped.register(automationRoutes);
        await scoped.register(reportRoutes);
        await scoped.register(viewRoutes);
        await scoped.register(dashboardRoutes);
        await scoped.register(publicSettingsRoutes);
      },
      { prefix: '/api/w/:workspaceId' },
    );
  });

  // 本番では画面のビルドも同じサーバーから配る
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) return reply.code(404).send({ error: '見つかりません' });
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
  console.log(`Reflex Bench サーバー: http://localhost:${env.port}`);
  // 定期のきっかけを 1 分ごとに見る
  setInterval(() => void runDueSchedules().catch((error) => console.error('定期の自動化で失敗', error)), 60_000);
}
