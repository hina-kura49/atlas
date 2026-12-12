# 設計

## 考え方（Twenty から取り入れたもの）

- **記録はメタデータから組み立てる。** 案件・対象機器・所見・作業も、`object_definitions` と `field_definitions` の行にすぎない。値は `records.data`（JSONB）に入る。項目や独自のオブジェクトを足しても、表の作り直しは要らない。
- **変化はすべて出来事（`events`）として残す。** タイムライン・自動化・Webhook・監査は同じ出来事を読む。
- **入口を分けない。** 画面も自動化も、同じ `createRecord` / `updateRecord` を通る。検証・権限・出来事の記録が一か所にまとまる。

## 守り（SaaS として）

| 何を | どうしている |
| --- | --- |
| テナントの分離 | すべての問い合わせに `workspace_id` を付ける。ワークスペースの外は「無い」と答える（404） |
| relation・user の値 | 同じワークスペースの記録・メンバーしか指せない（保存のときに確かめる） |
| 権限 | owner / admin / member / viewer。自動化は作った（最後に編集した）人の権限で動き、その人が抜けると止まる |
| セッション | Cookie（HttpOnly・SameSite=Lax・本番は Secure）。トークンは DB にハッシュだけ置く |
| CSRF | Cookie での変更の要求は `x-bench-csrf: 1` が必須（別サイトからは付けられない） |
| パスワード | scrypt。存在しないメールでも同じだけ時間をかける。15 分 10 回まで |
| Webhook（SSRF） | 宛先の IP を接続の直前に確かめる（DNS rebinding も止まる）。リダイレクトは追わない。本文は HMAC-SHA256 で署名 |
| 証拠のファイル | 必ずダウンロードさせる（`application/octet-stream`・`attachment`・`nosniff`）。SHA-256 を記録 |
| Markdown | 生の HTML は描かない。リンクは http(s) と内部だけ |
| AI | 依頼した人のランナーだけが処理する。CLI は道具なし・空の一時フォルダ |

## 自動化の流れ

1. `createRecord` などが出来事を書く（トランザクションの中）
2. 確定したあとに `runAutomationsForEvent` が、合う自動化を探して順に実行する
3. 自動化が起こした変化も出来事になり、また自動化を呼べる。深さ 3 で止める
4. 結果は `automation_runs` に残り、画面の「最後の実行」に出る

## AI の流れ

1. 画面・自動化から `ai_jobs` に依頼が入る（依頼した人 = `requested_by`）
2. その人のランナーが `/api/runner/claim` で 1 件取る（`for update skip locked`）
3. ランナーが手元の CLI で処理し、`/complete` で結果を返す
4. サーバーが記録にコメント（または文字の項目）として書き戻し、`ai.completed` の出来事を残す

## 公開前に決めること

- **AI のサブスク接続の規約。** Anthropic は、他社の製品が claude.ai のログイン（サブスクの利用枠）を提供することを、事前の許可なしには認めていない。いまの作りは「利用者が自分の Mac で、自分でログインした公式の CLI を動かす」だが、SaaS の機能として案内してよいかは各社（Anthropic・OpenAI・Google）に確かめる。だめなら API キーの部品（BYOK）を足す。
- コードの権利（OSS にするか・非公開か）
- メールの送信（招待・パスワードの再設定）、課金、監査ログの保存期間、バックアップ
- 添付ファイルの置き場所（いまは手元のディスク。S3 などへの差し替え）
- サインアップの登録済みメールの応答（いまは 409 で、登録の有無が分かる）

## MCP サーバー

- `POST /api/mcp`（Streamable HTTP、JSON で返す形）。鍵は設定の「MCP」で作る。`mcp_tokens` にはハッシュだけを置く。
- 鍵はワークスペースと人に結びつき、その人がメンバーである間だけ、その役割（閲覧のみは読むだけ）で動く。
- 道具: `get_workspace`・`list_records`・`get_record`・`create_record`・`update_record`・`delete_record`・`add_comment`。
- 書き込みは画面と同じ `createRecord`・`updateRecord` と項目の検証を通る。出来事の操作者は `api` になり、自動化もふつうに動く。
- 記録の中身は利用者や機器が書いたデータなので、AI への指示として扱わないよう、サーバーの説明に書いてある。
