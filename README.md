# Reflex Atlas

ハードウェアセキュリティ診断のための、チームで使うプロジェクト管理ツール（SaaS 向け）。
案件・対象機器・所見・作業を一つの場所で扱い、自動化と、手元の AI（Claude Code など）からの MCP で診断の手を止めない。

- 画面: Stripe のダッシュボードのような落ち着いた表と札に、[Reflex Design](https://github.com/reflex-hs/reflex-design) の図版。ボードだけは Linear のような密なカード
  - 対象機器の種類（ルーター・IP カメラ・車載 ECU など）は絵で選び、一覧・ボード・詳細にもその絵が出る
- ホーム: Stripe のホームのようなダッシュボード。今日の動き（昨日と比べる）、期間を選べる概要のグラフ（見つかった所見・閉じた所見・終わった作業、前の期間と比べる）、深刻度・案件ごとの対応中の所見
- データ: 項目の定義（メタデータ）から組み立てる記録。項目も独自のオブジェクトも画面から足せる
  - 表（その場で編集・列の出し入れ・並べ替え）とボード（ドラッグで状態を変える）
  - 記録の画面は 概要・動き・作業・ファイル のタブ
- 自動化: 「きっかけ・条件・すること」
  - きっかけ: 記録の出来事・手で実行（記録の画面の「実行」）・定期・外からの Webhook（`{{payload.x}}` で中身を使える）
  - すること: 項目の変更・記録の作成・記録を消す・コメント・Webhook（署名つき）
- AI: サーバーは AI を呼ばない。各メンバーが手元の Claude Code・Codex・Gemini CLI に Atlas を MCP サーバーとしてつなぎ、自分の権限で読み書きする

## 動かす（開発）

```sh
# Node 26 以上・pnpm・Docker
docker run -d --name reflex-bench-db -e POSTGRES_USER=bench -e POSTGRES_PASSWORD=bench -e POSTGRES_DB=bench \
  -p 127.0.0.1:55433:5432 -v reflex-bench-db-data:/var/lib/postgresql/data postgres:16
cp .env.example .env
pnpm install
pnpm db:seed     # 試しのデータ（demo@reflex-bench.local / reflex-bench-demo）。過去 3 か月の流れも入る
pnpm dev         # サーバー :4100 と画面 :4173
```

画面: http://localhost:4173

## MCP（AI からつなぐ）

設定の「MCP」で鍵を作ると、各 CLI へのつなぎ方がコマンドで出る。Claude Code なら:

```sh
claude mcp add --transport http reflex-atlas http://localhost:4173/api/mcp --header "Authorization: Bearer rbm_..."
```

- 道具: `get_workspace`・`list_records`・`get_record`・`create_record`・`update_record`・`delete_record`・`add_comment`
- 鍵はワークスペースと人に結びつき、その人の役割の範囲でだけ動く

## 構成

| 場所 | 中身 |
| --- | --- |
| `apps/server` | Fastify + PostgreSQL（`postgres`）。マイグレーションは `src/migrations/*.sql` |
| `apps/web` | React + Vite + TanStack Query + cmdk |
| `packages/shared` | 標準のオブジェクトの定義・自動化の型 |

## 権利

- コード: 未定（公開の形に合わせて決める）
- `apps/web/public/reflex/`: Reflex Design（Reflex Hardware Security, CC BY 4.0）
- Twenty（AGPL-3.0）の設計の考え方を参考にしたが、コードは使っていない
