import { AI_PROVIDERS, type AiWriteBack } from '@bench/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { addComment, PROMPT_PREAMBLE } from '../activity.js';
import { HttpError } from '../auth.js';
import { hashToken } from '../crypto.js';
import { sql } from '../db.js';
import { emitEvent } from '../events.js';
import { updateRecord } from '../records.js';
import { assertUuid, parse } from '../validation.js';

type RunnerRow = { id: string; workspaceId: string; ownerUserId: string; name: string };

// 走ったまま戻ってこない依頼は失敗にする
const STALE_MINUTES = 20;

const authenticateRunner = async (request: FastifyRequest): Promise<RunnerRow> => {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer runner_')) throw new HttpError(401, 'ランナーのトークンがありません');
  const [runner] = await sql<RunnerRow[]>`
    update runners set last_seen_at = now() where token_hash = ${hashToken(header.slice('Bearer '.length))}
    returning id, workspace_id, owner_user_id, name`;
  if (!runner) throw new HttpError(401, 'ランナーのトークンが正しくありません');
  const [member] = await sql<{ role: string }[]>`
    select role from members where workspace_id = ${runner.workspaceId} and user_id = ${runner.ownerUserId}`;
  if (!member || member.role === 'viewer') throw new HttpError(403, 'ランナーの持ち主に権限がありません');
  return runner;
};

const providersSchema = z.object({ providers: z.array(z.enum(AI_PROVIDERS)).max(AI_PROVIDERS.length) });

export const runnerApiRoutes = async (app: FastifyInstance): Promise<void> => {
  app.post('/api/runner/hello', async (request) => {
    const runner = await authenticateRunner(request);
    const { providers } = parse(providersSchema, request.body);
    await sql`update runners set providers = ${providers} where id = ${runner.id}`;
    const [workspace] = await sql<{ name: string }[]>`select name from workspaces where id = ${runner.workspaceId}`;
    return { runner: { id: runner.id, name: runner.name }, workspace: workspace?.name ?? '' };
  });

  app.post('/api/runner/claim', async (request, reply) => {
    const runner = await authenticateRunner(request);
    const { providers } = parse(providersSchema, request.body);
    await sql`
      update ai_jobs set status = 'failed', error = 'ランナーから結果が戻らなかった', finished_at = now()
      where workspace_id = ${runner.workspaceId} and status = 'running' and claimed_at < now() - ${`${STALE_MINUTES} minutes`}::interval`;
    const accepted = [...providers, 'any'];
    // 持ち主が依頼したものだけを取る。他人の依頼を自分のサブスクで処理しない。
    const [job] = await sql<{ id: string; provider: string; prompt: string }[]>`
      update ai_jobs set status = 'running', runner_id = ${runner.id}, claimed_at = now()
      where id = (
        select id from ai_jobs
        where workspace_id = ${runner.workspaceId} and requested_by = ${runner.ownerUserId}
          and status = 'queued' and provider = any(${accepted})
        order by created_at limit 1 for update skip locked)
      returning id, provider, prompt`;
    if (!job) return reply.code(204).send();
    return { id: job.id, provider: job.provider, prompt: `${PROMPT_PREAMBLE}\n\n---\n\n${job.prompt}` };
  });

  app.post<{ Params: { jobId: string } }>('/api/runner/jobs/:jobId/complete', async (request) => {
    const runner = await authenticateRunner(request);
    const body = parse(
      z.object({
        status: z.enum(['succeeded', 'failed']),
        usedProvider: z.enum(AI_PROVIDERS).optional(),
        result: z.string().max(200_000).optional(),
        error: z.string().max(5_000).optional(),
      }),
      request.body,
    );
    const [job] = await sql<{ id: string; workspaceId: string; recordId: string | null; requestedBy: string; writeBack: AiWriteBack }[]>`
      update ai_jobs set status = ${body.status}, used_provider = ${body.usedProvider ?? null}, result = ${body.result ?? null},
        error = ${body.error ?? null}, finished_at = now()
      where id = ${assertUuid(request.params.jobId, '依頼')} and runner_id = ${runner.id} and status = 'running'
      returning id, workspace_id, record_id, requested_by, write_back`;
    if (!job) throw new HttpError(404, '処理中の依頼が見つかりません');

    if (body.status === 'succeeded' && job.recordId && body.result) {
      const actor = { kind: 'runner' as const, userId: job.requestedBy };
      try {
        if (job.writeBack.type === 'field') {
          await updateRecord(job.workspaceId, job.recordId, { [job.writeBack.field]: body.result }, actor);
        } else {
          await addComment(job.workspaceId, job.recordId, body.result, { kind: 'ai', userId: job.requestedBy, aiJobId: job.id }, actor);
        }
      } catch (error) {
        await sql`update ai_jobs set error = ${`書き戻しに失敗: ${(error as Error).message}`} where id = ${job.id}`;
      }
    }
    await emitEvent(sql, {
      workspaceId: job.workspaceId,
      type: 'ai.completed',
      objectKey: null,
      recordId: job.recordId,
      actor: { kind: 'runner', userId: job.requestedBy },
      payload: { jobId: job.id, status: body.status, provider: body.usedProvider ?? null },
    });
    return { ok: true };
  });
};
