// 自動化の画面（Automations.tsx）と、shared のひな形（automationTemplates.ts）・絞り込みの言葉（views.ts）
export default {
  // きっかけ
  '出来事': 'Event',
  '記録が作られた・変わったときなど': 'When a record is created, updated, and more',
  '手で実行': 'Manual',
  '記録の画面の「実行」から': 'From “Run” on a record page',
  '定期': 'Scheduled',
  '決まった間隔で': 'At a fixed interval',
  '外からの Webhook': 'Incoming webhook',
  '外のツールから POST されたとき': 'When an external tool sends a POST',

  // 出来事
  '作られたとき': 'is created',
  '変わったとき': 'is updated',
  '消されたとき': 'is deleted',
  'ゴミ箱から戻されたとき': 'is restored from Trash',
  'コメントが付いたとき': 'gets a comment',
  'ファイルが付いたとき': 'gets a file',
  '{object}が': '{object}',
  '{object}で': '{object}',
  '{object}が{event}': 'When {object} {event}',
  '{object}の画面から手で実行': 'Run manually from the {object} page',
  '外から Webhook が届いたとき': 'When an incoming webhook arrives',

  // 条件・絞り込みの比べ方（views.ts の FILTER_OP_LABELS も同じ言葉）
  'が次と同じ': 'is',
  'が次と違う': 'is not',
  'が次のどれか': 'is any of',
  'が次を含む': 'contains',
  'が空': 'is empty',
  'が空でない': 'is not empty',
  'が次以上': 'is at least',
  'が次以下': 'is at most',
  'が次に変わった': 'changed to',
  '空': 'is empty',
  '空でない': 'is not empty',

  // すること
  '項目を変える': 'Update a field',
  '記録を作る': 'Create a record',
  '記録を消す': 'Delete the record',
  'コメントを付ける': 'Add a comment',
  'Webhook を送る': 'Send a webhook',
  '{field} を {value} に': 'Set {field} to {value}',
  '{object} を作る': 'Create {object}',
  '「{text}」': '“{text}”',
  '{{record.identifier}} の確認': 'Check {{record.identifier}}',

  // 間隔
  '15 分ごと': 'Every 15 minutes',
  '1 時間ごと': 'Every hour',
  '6 時間ごと': 'Every 6 hours',
  '毎日': 'Daily',
  '毎週': 'Weekly',
  '{count} 分ごと': 'Every {count} minutes',

  // 実行の結果
  '成功': 'Succeeded',
  '失敗': 'Failed',
  '飛ばした': 'Skipped',

  // 差し込みの説明
  '{{record.identifier}}・{{record.<項目>}}・{{record}}（全体）・{{url}} が使えます':
    'You can use {{record.identifier}}, {{record.<field>}}, {{record}} (whole record), and {{url}}',
  '定期の自動化は、記録を作るか Webhook を送るだけです': 'Scheduled automations can only create records or send webhooks',
  '届いた JSON を {{payload.<キー>}} で使えます（例: {{payload.title}}・{{payload.device.model}}）':
    'Use the received JSON with {{payload.<key>}} (e.g. {{payload.title}}, {{payload.device.model}})',

  // 作る画面
  '作る記録の中身が JSON になっていません': 'The record data is not valid JSON',
  '保存できませんでした': 'Couldn’t save',
  '控えておくもの': 'Save these now',
  '控えました': 'I’ve saved them',
  'この画面を閉じると二度と見られません。': 'You won’t be able to see these again after closing this dialog.',
  '受け取りの URL（ここに JSON を POST）': 'Incoming URL (POST JSON here)',
  'UART が開いている': 'UART is exposed',
  '送る Webhook の署名の鍵': 'Outgoing webhook signing secret',
  '受け取る側で {header}（HMAC-SHA256、「タイムスタンプ.本文」に対して）を確かめるのに使います。':
    'Use it on the receiving side to verify {header} (HMAC-SHA256 over “timestamp.body”).',
  '自動化を作る': 'New automation',
  'やめる': 'Cancel',
  '作る': 'Create',
  '名前': 'Name',
  '例: Critical の所見で作業を作る': 'e.g. Create a task for Critical findings',
  'きっかけ': 'Trigger',
  '作ると、受け取りの URL が一度だけ表示されます。URL を知っている人なら誰でも送れるので、秘密にしてください。':
    'The incoming URL is shown only once after you create it. Anyone with the URL can send to it, so keep it secret.',
  '条件（すべて満たすとき）': 'Conditions (all must match)',
  '項目': 'Field',
  '値': 'Value',
  '条件を足す': 'Add condition',
  'すること（上から順に）': 'Actions (run in order)',
  '元の記録をつなぐ項目（例: finding）': 'Field to link the source record (e.g. finding)',
  'きっかけになった記録を消します（元に戻せません）。': 'Deletes the record that triggered this (cannot be undone).',
  '{{record.identifier}} などが使えます': 'You can use {{record.identifier}} and more',
  'することを足す': 'Add action',

  // 実行の記録
  '{name} の実行の記録': 'Run history: {name}',
  '閉じる': 'Close',
  'まだ動いていません。': 'No runs yet.',

  // ひな形の一覧
  '「{title}」を作りました。': 'Created “{title}”.',
  '作れませんでした': 'Couldn’t create',
  'ひな形から作る': 'Start from a template',
  '追加済み': 'Added',
  '設定して使う': 'Set up',
  '使う': 'Use',
  '変えて使う': 'Customize',

  // 一覧
  '自動化': 'Automations',
  'きっかけ → 条件 → すること': 'Trigger → Conditions → Actions',
  '記録の出来事・手での実行・定期・外からの Webhook をきっかけに、項目の変更・記録の作成・コメント・Webhook を順に行います。自動化は作った人の権限で動きます。':
    'Triggered by record events, manual runs, schedules, or incoming webhooks, automations update fields, create records, add comments, and send webhooks in order. Automations run with the permissions of the person who created them.',
  '自動化はまだありません': 'No automations yet',
  'すること': 'Actions',
  '最後の実行': 'Last run',
  '止めている': 'Paused',
  '有効': 'Enabled',
  'この自動化を消しますか？': 'Delete this automation?',

  // ひな形（packages/shared/src/automationTemplates.ts）
  'Critical の所見に、至急の作業を作る': 'Create an urgent task for Critical findings',
  'Critical の所見ができたら、同じ案件に「至急」の作業を作り、所見にコメントを残します。':
    'When a Critical finding is created, creates an urgent task in the same engagement and comments on the finding.',
  '【至急】{{record.identifier}} を再現して依頼元に一報': '[Urgent] Reproduce {{record.identifier}} and notify the client',
  'Critical なので、至急の作業を作りました。': 'Created an urgent task because this is Critical.',
  'High の所見に、確認の作業を作る': 'Create a review task for High findings',
  'High の所見ができたら、再現と影響を確かめる作業を、同じ案件に作ります。':
    'When a High finding is created, creates a task in the same engagement to reproduce it and assess impact.',
  '{{record.identifier}} の再現と影響の確認': 'Reproduce {{record.identifier}} and assess impact',
  '再現できた所見を、報告書の作業にする': 'Turn reproduced findings into report tasks',
  '所見が「再現済み」になったら、報告書に書く作業を作ります。': 'When a finding is marked reproduced, creates a task to write it up in the report.',
  '{{record.identifier}} を報告書に書く': 'Write up {{record.identifier}} in the report',
  '修正済みの所見に、再試験の作業を作る': 'Create a retest task for fixed findings',
  '所見が「修正済み」になったら、直ったかを確かめる再試験の作業を作ります。': 'When a finding is marked fixed, creates a retest task to verify the fix.',
  '{{record.identifier}} の再試験': 'Retest {{record.identifier}}',
  '修正済みになったので、再試験の作業を作りました。': 'Marked fixed, so a retest task was created.',
  '対象機器を足したら、分解の作業を作る': 'Create a teardown task for new devices',
  '対象機器を登録したら、分解して口（UART・JTAG など）と攻撃面を洗い出す作業を作ります。':
    'When a device is added, creates a task to tear it down and map its interfaces (UART, JTAG, etc.) and attack surface.',
  '{{record.identifier}} を分解して、口と攻撃面を洗い出す': 'Tear down {{record.identifier}} and map interfaces and attack surface',
  '案件の完了のときに、片付けを促す': 'Prompt cleanup when an engagement is done',
  '案件が「完了」になったら、残った作業と、証拠のファイルの扱いを確かめるようコメントします。':
    'When an engagement is marked done, comments a reminder to check remaining tasks and how evidence files are handled.',
  '案件が完了になりました。終わっていない作業が残っていないか、証拠のファイルや機器の返却・消去の扱いを確かめてください。':
    'This engagement is done. Check for unfinished tasks, and confirm how evidence files and device return or wiping are handled.',
  'Critical の所見を、Slack などに知らせる': 'Notify Slack and others of Critical findings',
  'Critical の所見ができたら、指定した URL（Slack・Discord・Teams の受け口など）に知らせます。':
    'When a Critical finding is created, sends a notification to a URL you choose (Slack, Discord, Teams webhooks, etc.).',
  '知らせる先の URL を入れてください': 'Enter the URL to notify',
  'Critical の所見を知らせる': 'Notify on Critical findings',
  '外の道具の結果から、所見を作る': 'Create findings from external tool results',
  'ファームウェアを調べる道具や CI から POST された内容で、所見を作ります。受け口の URL は作ったときに出ます。':
    'Creates findings from data POSTed by firmware analysis tools or CI. The incoming URL is shown when you create it.',
  '中身の形（payload の項目名）を確かめてから作ってください': 'Check the payload shape (field names) before creating',
};
