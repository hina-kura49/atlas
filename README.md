<p align="center">
  <img src="apps/web/public/logo.svg" width="72" height="72" alt="">
</p>

<h1 align="center">Reflex Atlas</h1>

<p align="center">
  ハードウェアセキュリティ診断のチームのための、案件管理の SaaS。<br>
  案件・対象機器・所見・作業をひとつの地図にまとめ、自動化と手元の AI で診断の手を止めない。
</p>

---

## できること

| | |
| --- | --- |
| **案件を地図にする** | 案件・対象機器・所見・作業をつなげて管理。左のメニューから、進行中の案件の進み具合がひと目で分かる |
| **所見を追う** | 深刻度（Critical〜Info）・攻撃面・CVSS・CWE・CVE・再現手順・対策。証拠のファイルは SHA-256 つきで残す |
| **表とボード** | Linear のような表とボード。絞り込み・並べ替え・まとめ方・出す項目を、種類ごとに覚える |
| **ホーム** | 対応中の所見と作業、期限切れ、期間を選べるグラフ（前の期間と比べる）、案件ごとの対応中 |
| **自動化** | 「きっかけ → 条件 → すること」。ひな形から 1 回押すだけで作れる（Critical の所見に至急の作業、修正済みで再試験 など） |
| **手元の AI とつなぐ** | MCP サーバーを内蔵。各メンバーが自分の AI の CLI から、自分の権限で読み書きできる |
| **チームで使う** | 複数のワークスペース・招待・役割（所有者・管理者・メンバー・閲覧のみ）。アイコンや色も変えられる |
| **形を変える** | 項目も、独自の種類（オブジェクト）も画面から足せる |

## 動かす（開発）

必要なもの: Node 26 以上・pnpm・Docker

```sh
docker run -d --name reflex-bench-db -e POSTGRES_USER=bench -e POSTGRES_PASSWORD=bench -e POSTGRES_DB=bench \
  -p 127.0.0.1:55433:5432 -v reflex-bench-db-data:/var/lib/postgresql/data postgres:16
cp .env.example .env
pnpm install
pnpm db:seed     # 試しのデータ。過去 3 か月の流れも入る
pnpm dev         # サーバー :4100 と画面 :4173
```

http://localhost:4173 を開き、試しのアカウント `demo@reflex-bench.local` / `reflex-bench-demo` でログインする（手元の開発用だけ）。

| コマンド | 中身 |
| --- | --- |
| `pnpm dev` | サーバーと画面を開発モードで動かす |
| `pnpm build` | 画面とサーバーを組み立てる |
| `pnpm -r typecheck` | 型を確かめる |
| `pnpm --filter @bench/server test` | サーバーの試験 |
| `pnpm db:migrate` | DB の移行を当てる（サーバーの起動時にも当たる） |

## AI からつなぐ（MCP）

設定の「MCP」で鍵を作ると、各 CLI へのつなぎ方がコマンドで出る。たとえば:

```sh
<CLI> mcp add --transport http reflex-atlas http://localhost:4173/api/mcp --header "Authorization: Bearer rbm_..."
```

つないだら「PRJ-1 の High の所見を見て、作業に分けて自分に割り当てて」のように頼める。

- 道具: `get_workspace`・`list_records`・`get_record`・`create_record`・`update_record`・`delete_record`・`add_comment`
- 選択肢は表示名で、担当はメール・名前・`me` で、記録は `FND-3` のような ID で指せる
- 鍵はワークスペースと人に結びつき、その人がメンバーである間だけ、その役割の範囲で動く。DB にはハッシュだけを置く
- サーバー自身は AI を呼ばない

## 構成

```
apps/
  server/   Fastify + PostgreSQL（porsager/postgres）・zod。移行は src/migrations/*.sql
  web/      React 19 + Vite + TanStack Query + react-router + cmdk + lucide
packages/
  shared/   標準の種類の定義・自動化の型とひな形・テンプレートの展開
docs/
  architecture.md   設計・安全の決めごと・公開前に決めること
```

## 安全のための決めごと

- セッションは HttpOnly の Cookie。Cookie での変更の要求には `x-bench-csrf: 1` が必須
- パスワードは scrypt。ログインは 15 分に 10 回まで
- 外への Webhook は接続の直前に宛先の IP を確かめ（DNS rebinding も止める）、本文は HMAC-SHA256 で署名
- 証拠のファイルは必ずダウンロードさせる。アイコンの画像は PNG・JPEG・WebP だけ（SVG は受け付けない）
- 詳しくは [`docs/architecture.md`](docs/architecture.md)

## 権利

- コード: 未定（公開の形に合わせて決める）
- 図版（`apps/web/public/reflex/`）: [Reflex Design](https://github.com/reflex-hs/reflex-design)（Reflex Hardware Security, CC BY 4.0）
- そのほかの素材と参考にしたもの: [`LICENSE-ASSETS.md`](LICENSE-ASSETS.md)
