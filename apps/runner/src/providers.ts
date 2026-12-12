import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AiProvider } from '@bench/shared';

// 各社の公式 CLI を、利用者本人がログインした状態のまま呼ぶ。
// 依頼の文には機器や他人が書いたデータが混ざるので、どの CLI も道具（コマンド実行・ファイル書き込み・Web）を使えない形で動かす。

export type ProviderRun = { text: string };

type Provider = {
  command: string;
  available: () => boolean;
  run: (prompt: string, workdir: string, signal: AbortSignal) => Promise<ProviderRun>;
};

const exists = (command: string): boolean => spawnSync('which', [command], { stdio: 'ignore' }).status === 0;

const runProcess = (
  command: string,
  args: string[],
  input: string,
  workdir: string,
  signal: AbortSignal,
): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: workdir, signal, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} が終了コード ${code} で止まった: ${stderr.slice(-800) || stdout.slice(-800)}`));
    });
    child.stdin.end(input);
  });

export const PROVIDERS: Record<AiProvider, Provider> = {
  claude: {
    command: 'claude',
    available: () => exists('claude'),
    run: async (prompt, workdir, signal) => {
      const { stdout } = await runProcess(
        'claude',
        ['-p', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--no-session-persistence'],
        prompt,
        workdir,
        signal,
      );
      const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
      if (parsed.is_error || typeof parsed.result !== 'string') throw new Error(`claude がエラーを返した: ${stdout.slice(0, 500)}`);
      return { text: parsed.result };
    },
  },
  codex: {
    command: 'codex',
    available: () => exists('codex'),
    run: async (prompt, workdir, signal) => {
      const output = path.join(workdir, 'last-message.txt');
      await runProcess(
        'codex',
        ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--color', 'never', '-o', output, '-'],
        prompt,
        workdir,
        signal,
      );
      return { text: (await readFile(output, 'utf8')).trim() };
    },
  },
  gemini: {
    command: 'gemini',
    available: () => exists('gemini'),
    run: async (prompt, workdir, signal) => {
      // 非対話では、承認の要る道具は使われない
      const { stdout } = await runProcess('gemini', ['--approval-mode', 'default', '-p', '以下の依頼に答えてください。'], prompt, workdir, signal);
      return { text: stdout.trim() };
    },
  },
};

export const detectProviders = (): AiProvider[] =>
  (Object.keys(PROVIDERS) as AiProvider[]).filter((name) => PROVIDERS[name].available());

// 毎回、空の一時フォルダで動かし、手元のプロジェクトのファイルや設定を読ませない
export const runInSandbox = async (provider: AiProvider, prompt: string, timeoutMs: number): Promise<ProviderRun> => {
  const workdir = await mkdtemp(path.join(tmpdir(), 'reflex-bench-runner-'));
  try {
    return await PROVIDERS[provider].run(prompt, workdir, AbortSignal.timeout(timeoutMs));
  } finally {
    await rm(workdir, { recursive: true, force: true });
  }
};
