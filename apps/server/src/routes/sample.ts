import type { FastifyInstance } from 'fastify';
import { requireRole } from '../auth.js';
import { requestLang } from '../i18n/index.js';
import { createSample, loadSample, removeSample } from '../sample.js';
import { actorOf } from './records.js';

type WorkspaceParams = { workspaceId: string };

// 最初のチュートリアルの見本の案件
export const sampleRoutes = async (app: FastifyInstance): Promise<void> => {
  app.get<{ Params: WorkspaceParams }>('/sample', async (request) => {
    const { workspaceId } = requireRole(request, 'viewer');
    const sample = await loadSample(workspaceId);
    // 作っている途中（{}）は、まだ無いものとして返す
    return { sample: sample && sample.project ? sample : null };
  });
  app.post<{ Params: WorkspaceParams }>('/sample', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    return { sample: await createSample(workspaceId, actorOf(request), requestLang(request)) };
  });
  app.delete<{ Params: WorkspaceParams }>('/sample', async (request) => {
    const { workspaceId } = requireRole(request, 'member');
    await removeSample(workspaceId, actorOf(request));
    return { ok: true };
  });
};
