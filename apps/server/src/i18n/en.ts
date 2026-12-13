import type { Dictionary } from '@bench/shared';

// サーバーが返す文（エラーなど）の英語。見出し語は日本語の文そのもの
export const EN: Dictionary = {
  サーバーで問題が起きました: 'Something went wrong on the server',
  見つかりません: 'Not found',
  入力が正しくありません: 'Invalid input',

  // 見つからない（assertUuid などから）
  記録が見つかりません: 'Record not found',
  ワークスペースが見つかりません: 'Workspace not found',
  メンバーが見つかりません: 'Member not found',
  ファイルが見つかりません: 'File not found',
  自動化が見つかりません: 'Automation not found',
  オブジェクトが見つかりません: 'Object not found',
  項目が見つかりません: 'Field not found',

  // ログイン・権限
  要求の形が正しくありません: 'Malformed request',
  ログインしてください: 'Please log in',
  この操作の権限がありません: "You don't have permission to do this",
  'パスワードは 10 文字以上にしてください': 'Password must be at least 10 characters',
  しばらく待ってからやり直してください: 'Too many attempts. Please wait and try again',
  このメールアドレスは登録済みです: 'This email is already registered',
  メールアドレスかパスワードが違います: 'Incorrect email or password',
  名前を入れてください: 'Enter a name',
  '持ち主になれるワークスペースは 20 個までです': 'You can own up to 20 workspaces',
  いまのパスワードが違います: 'Current password is incorrect',
  '招待が見つからないか、期限が切れています': 'Invite not found or expired',

  // 画像
  画像が大きすぎます: 'Image is too large',
  '画像は PNG・JPEG・WebP にしてください': 'Image must be PNG, JPEG, or WebP',

  // 項目と値
  '項目「{key}」はありません': 'Field "{key}" does not exist',
  '「{label}」は必須です': '"{label}" is required',
  '「{label}」の値が正しくありません': 'Invalid value for "{label}"',

  // ワークスペースの設定
  項目のキーは英小文字で始まる英数字にしてください: 'Field key must be alphanumeric and start with a lowercase letter',
  所有者の権限は変えられません: "The owner's role can't be changed",
  このメンバーは外せません: "This member can't be removed",
  '略号は英大文字 2〜5 字にしてください': 'Prefix must be 2–5 uppercase letters',
  'オブジェクトは 50 個までです': 'You can have up to 50 objects',
  同じキーか略号のオブジェクトがあります: 'An object with the same key or prefix already exists',
  同じキーの項目があります: 'A field with the same key already exists',
  '項目は 60 個までです': 'You can have up to 60 fields',
  '選択肢を 1 つ以上入れてください': 'Add at least one option',
  つなぐ先のオブジェクトを選んでください: 'Choose an object to link to',
  選択肢のない項目です: 'This field has no options',
  標準の項目は消せません: "Standard fields can't be deleted",

  // 記録・ファイル
  ファイルがありません: 'No file provided',
  'ファイルは {size}MB までです': 'Files must be {size} MB or smaller',

  // ダッシュボード
  '期間は 7・28・90 日のどれか': 'Period must be 7, 28, or 90 days',
  タイムゾーンが分かりません: 'Unknown time zone',

  // 自動化
  '定期と Webhook のきっかけには条件を付けられません': "Scheduled and webhook triggers can't have conditions",
  '条件の項目「{key}」はありません': 'Condition field "{key}" does not exist',
  'このきっかけには元の記録がないので、記録を変える動作は使えません':
    "This trigger has no source record, so actions that change a record can't be used",
  '「{key}」はつなぐ項目ではありません': '"{key}" is not a relation field',
  'Webhook のきっかけとほかのきっかけは切り替えられません。作り直してください':
    "You can't switch between a webhook trigger and other triggers. Create a new automation instead",
  手動で動かす自動化ではありません: "This automation can't be run manually",
  この種類の記録では動かせません: "This automation can't run on this kind of record",
  条件に合いません: "Conditions didn't match",
  作成者に権限がありません: "The automation's creator doesn't have permission",

  // 送り先の URL（Webhook）
  'URL が正しくありません': 'Invalid URL',
  'https:// の URL だけ送れます': 'Only https:// URLs are allowed',
  'URL に認証情報は入れられません': "URLs can't contain credentials",
  この宛先には送れません: "Can't send to this destination",
  '公開した自動化が見つかりません': 'Shared automation not found',
  '自分が公開したものは通報できません': 'You can’t report your own shared automation',
  '自分で足した種類や項目（{keys}）を使っている自動化は公開できません': 'Automations that use custom objects or fields ({keys}) can’t be shared',
  'この自動化はほかの人が公開しています': 'Someone else already shared this automation',
  '公開は 1 日に {count} 件までです': 'You can share up to {count} automations a day',
  '送り先の URL を入れてから使ってください': 'Enter a destination URL before using this',
  '公開した自動化': 'Shared automation',

  // 先行利用の申し込み
  'いまは申し込み制です。先行利用を申し込んでください': 'Reflex Atlas is invite-only for now. Please apply for early access.',
  'チーム・会社の名前を入れてください': 'Enter your team or company name',
  '会社・チームの名前を入れてください': 'Enter your company or team name',
  '登録のリンクが見つからないか、期限が切れています': 'This sign-up link is invalid or has expired',
  '申し込みのときのメールアドレスで登録してください': 'Use the email address you applied with',
  見本の案件はもうあります: 'The sample engagement already exists',
};
