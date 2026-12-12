import { runDemoSeed } from './seedDemo.js';
import { HISTORY_JA } from './seedHistory.js';

// 開発用の試しのデータ。何度流しても、同じメールアドレスの人がいれば何もしない。
// 英語の画面用は seedEn.ts（pnpm db:seed:en）。
await runDemoSeed({
  email: 'demo@reflex-bench.local',
  locale: null,
  project: {
    name: '家庭用 Wi-Fi ルーター RX-3000 診断', client: 'サンプル電機',
    scope: '- 対象: RX-3000（ファームウェア 1.4.2）\n- 範囲: 基板のデバッグ端子、ブートチェーン、ファームウェア、Web 管理画面\n- 破壊を伴う試験（チップの取り外し）は 1 台まで可',
  },
  router: { name: 'RX-3000 本体', vendor: 'サンプル電機' },
  camera: { name: '見守りカメラ CAM-1', vendor: 'サンプル電機' },
  uartFinding: {
    title: 'UART から認証なしで root シェルに入れる',
    description: '基板の J4（未実装のピンヘッダ）が UART で、115200 8N1。起動後に Enter を押すと、ログインなしで root のシェルが出る。',
    reproduction: '1. 基板の J4 に 3.3V の USB-UART をつなぐ\n2. `picocom -b 115200 /dev/ttyUSB0`\n3. 起動後に Enter',
  },
  ubootFinding: {
    title: 'U-Boot の環境変数で起動引数を書き換えられる',
    description: '起動の 1 秒の間にキーを押すと U-Boot のプロンプトに入れ、bootargs に init=/bin/sh を足せる。',
  },
  keyFinding: {
    title: 'ファームウェアに共通の秘密鍵が入っている',
    description: 'SPI フラッシュから吸い出した squashfs の /etc/ssl/private に、全台共通と思われる RSA の秘密鍵がある。',
  },
  tasks: ['SPI フラッシュの吸い出し（2 回目・照合用）', 'Web 管理画面の認証まわりを確認', '報告書の下書き', 'JTAG の有無を確認'],
  uartVideoTask: 'UART の所見の再現動画を撮る',
  automation: {
    name: 'Critical の所見には確認の作業を作る',
    taskTitle: '【至急】{{record.identifier}} を再現して依頼元に一報',
    comment: 'Critical なので確認の作業を作りました。',
  },
  history: HISTORY_JA,
});
