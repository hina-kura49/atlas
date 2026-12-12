import { parseArgs } from 'node:util';
import { AI_PROVIDERS, type AiProvider } from '@bench/shared';
import { detectProviders, runInSandbox } from './providers.js';

// 自分の Mac で動かし、自分が依頼した AI の仕事だけを、自分のサブスクの CLI で処理する。
const { values } = parseArgs({
  options: {
    server: { type: 'string', default: process.env.BENCH_SERVER ?? 'http://localhost:4100' },
    token: { type: 'string', default: process.env.BENCH_RUNNER_TOKEN },
    providers: { type: 'string' },
    interval: { type: 'string', default: '5' },
    timeout: { type: 'string', default: '600' },
    once: { type: 'boolean', default: false },
  },
});

if (!values.token) {
  console.error('トークンがありません。画面の「AI ランナー」で登録して、BENCH_RUNNER_TOKEN か --token で渡してください。');
  process.exit(1);
}

const server = values.server.replace(/\/$/, '');
const headers = { authorization: `Bearer ${values.token}`, 'content-type': 'application/json' };
const installed = detectProviders();
const wanted = values.providers ? (values.providers.split(',').map((name) => name.trim()) as AiProvider[]) : installed;
const providers = wanted.filter((name) => AI_PROVIDERS.includes(name) && installed.includes(name));
if (providers.length === 0) {
  console.error(`使える CLI がありません（claude・codex・gemini のどれかを入れてログインしてください）。見つかったもの: ${installed.join(', ') || 'なし'}`);
  process.exit(1);
}

const call = async (pathname: string, body: unknown): Promise<Response> => {
  const response = await fetch(`${server}${pathname}`, { method: 'POST', headers, body: JSON.stringify(body) });
  if (response.status >= 400) throw new Error(`${pathname}: ${response.status} ${await response.text()}`);
  return response;
};

type Job = { id: string; provider: AiProvider | 'any'; prompt: string };

const pickProvider = (job: Job): AiProvider => (job.provider === 'any' ? providers[0]! : job.provider);

const handle = async (job: Job): Promise<void> => {
  const provider = pickProvider(job);
  const started = Date.now();
  console.log(`依頼 ${job.id.slice(0, 8)} を ${provider} で処理します`);
  try {
    const { text } = await runInSandbox(provider, job.prompt, Number(values.timeout) * 1000);
    await call(`/api/runner/jobs/${job.id}/complete`, { status: 'succeeded', usedProvider: provider, result: text });
    console.log(`  完了（${Math.round((Date.now() - started) / 1000)} 秒）`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await call(`/api/runner/jobs/${job.id}/complete`, { status: 'failed', usedProvider: provider, error: message.slice(0, 4000) });
    console.error(`  失敗: ${message.slice(0, 300)}`);
  }
};

const hello = (await (await call('/api/runner/hello', { providers })).json()) as { runner: { name: string }; workspace: string };
console.log(`ランナー「${hello.runner.name}」（${hello.workspace}）を始めます。使う CLI: ${providers.join(', ')}`);

let stopping = false;
process.on('SIGINT', () => {
  if (stopping) process.exit(1);
  stopping = true;
  console.log('\n今の依頼が終わったら止めます（もう一度 Ctrl+C で今すぐ止める）');
});

while (!stopping) {
  try {
    const response = await call('/api/runner/claim', { providers });
    if (response.status === 200) {
      await handle((await response.json()) as Job);
      continue;
    }
  } catch (error) {
    console.error(`サーバーに届きません: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (values.once) break;
  await new Promise((resolve) => setTimeout(resolve, Number(values.interval) * 1000));
}
