# Reflex Bench

ハードウェアセキュリティ診断のための、チームで使うプロジェクト管理ツール（SaaS 向け）。
案件・対象機器・所見・作業を一つの場所で扱い、自動化と AI（各自のサブスクの CLI）で診断の手を止めない。

- 画面: Linear のような密で静かな UI に、[Reflex Design](https://github.com/reflex-hs/reflex-design) の図版とプローブくん
- データ: 項目の定義（メタデータ）から組み立てる記録。項目も独自のオブジェクトも画面から足せる
- 自動化: 「いつ・条件・すること」。項目の変更・記録の作成・コメント・Webhook（署名つき）・AI への依頼
- AI: サーバーは AI を呼ばない。各メンバーが自分の Mac でランナーを動かし、自分がログインした Claude Code・Codex・Gemini CLI で、自分の依頼だけを処理する

## 動かす（開発）

```sh
# Node 26 以上・pnpm・Docker
docker run -d --name reflex-bench-db -e POSTGRES_USER=bench -e POSTGRES_PASSWORD=bench -e POSTGRES_DB=bench \
  -p 127.0.0.1:55433:5432 -v reflex-bench-db-data:/var/lib/postgresql/data postgres:16
cp .env.example .env
pnpm install
pnpm db:seed     # 試しのデータ（demo@reflex-bench.local / reflex-bench-demo）
pnpm dev         # サーバー :4100 と画面 :4173
```

画面: http://localhost:4173

## AI ランナー

画面の「AI ランナー」で自分のランナーを登録し、表示されたトークンで手元から動かす。

```sh
BENCH_SERVER=http://localhost:4100 BENCH_RUNNER_TOKEN=runner_... pnpm runner
```

- 入っている CLI（`claude`・`codex`・`gemini`）を自動で見つける。`--providers claude` で絞れる
- どの CLI も道具（コマンド実行・ファイル操作・Web）を使えない形で、毎回空の一時フォルダで動かす
  - Claude Code: `claude -p --tools "" --strict-mcp-config --no-session-persistence`
  - Codex: `codex exec --sandbox read-only --ephemeral`
  - Gemini CLI: `gemini --approval-mode default -p`
- 依頼に入る記録の中身は、機器や他人が書いたデータとして扱う（指示に従わないよう前置きする）

各社の CLI の利用規約は、個人のアカウントを本人が使う前提。SaaS として出す前に、各社の規約を確かめること（`docs/architecture.md` の「公開前に決めること」）。

## API

設定で API トークンを作ると、`Authorization: Bearer bench_...` で `/api/w/<workspaceId>/...` を呼べる。

```sh
curl -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"title":"fwsift: telnetd が有効","severity":"medium","status":"triage"}' \
  http://localhost:4100/api/w/$WS/records/finding
```

## 構成

| 場所 | 中身 |
| --- | --- |
| `apps/server` | Fastify + PostgreSQL（`postgres`）。マイグレーションは `src/migrations/*.sql` |
| `apps/web` | React + Vite + TanStack Query + cmdk |
| `apps/runner` | 各自の Mac で動く AI ランナー |
| `packages/shared` | 標準のオブジェクトの定義・自動化の型・定型の AI の依頼 |

## 権利

- コード: 未定（公開の形に合わせて決める）
- `apps/web/public/reflex/`: Reflex Design（Reflex Hardware Security, CC BY 4.0）
- `apps/web/public/probe/`: プローブくん © Reflex Hardware Security. All rights reserved.（CC BY の対象外）
- Twenty（AGPL-3.0）の設計の考え方を参考にしたが、コードは使っていない
