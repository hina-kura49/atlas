import { runDemoSeed } from './seedDemo.js';
import type { HistoryContent } from './seedHistory.js';

// 英語の画面のスクリーンショット用の試しのアカウント。中身は seed.ts と同じ形で、文面だけ英語。
// 何度流しても、同じメールアドレスの人がいれば何もしない。

// 過去 3 か月の流れ（seedHistory.ts の HISTORY_JA と同じ並び・同じ数）
const HISTORY_EN: HistoryContent = {
  plans: [
    { name: 'Industrial gateway GW-200 assessment', targetName: 'Industrial gateway GW-200', client: 'Factory Automation Inc.', kind: 'pcb', start: 88, length: 30, status: 'done' },
    { name: 'Smart lock SL-5 assessment', targetName: 'Smart lock SL-5', client: 'HomeTech', kind: 'smart-lock', start: 60, length: 28, status: 'done' },
    { name: 'EV charger EC-11 assessment', targetName: 'EV charger EC-11', client: 'Mobility Power', kind: 'ev-charger', start: 34, length: 40, status: 'reporting' },
    { name: 'Surveillance drone D-2 assessment', targetName: 'Surveillance drone D-2', client: 'Sky Inspection', kind: 'drone', start: 14, length: 30, status: 'active' },
  ],
  findings: [
    ['Wi-Fi password printed in plaintext in UART logs', 'debug'],
    ['JTAG left enabled on production boards', 'debug'],
    ['Bootloader signature verification can be skipped', 'boot'],
    ['Firmware updates are not signed', 'firmware'],
    ['Outdated BusyBox with known vulnerabilities', 'firmware'],
    ['telnetd running on a hidden port', 'network'],
    ['No CSRF protection on the admin interface', 'web'],
    ['Admin interface sessions never expire', 'web'],
    ['Cloud API key embedded in the mobile app', 'mobile'],
    ['BLE pairing uses Just Works', 'wireless'],
    ['MQTT connections require no authentication', 'cloud'],
    ['Unencrypted user data on eMMC', 'storage'],
    ['Voltage glitching bypasses readout protection', 'physical'],
    ['RNG seeded only with boot time', 'crypto'],
    ['Debug commands left in production firmware', 'debug'],
    ['No write protection on SPI flash', 'storage'],
  ],
  tasks: [
    'Photograph the board', 'Locate the UART', 'Dump the firmware', 'Extract with binwalk',
    'Test the web admin interface', 'Write reproduction steps for findings', 'Meeting with the client', 'Review the report',
  ],
};

await runDemoSeed({
  email: 'demo-en@reflex-bench.local',
  locale: 'en',
  project: {
    name: 'Home Wi-Fi router RX-3000 assessment', client: 'Sample Electric',
    scope: '- Target: RX-3000 (firmware 1.4.2)\n- In scope: on-board debug ports, boot chain, firmware, web admin interface\n- Destructive testing (chip removal) allowed on one unit only',
  },
  router: { name: 'RX-3000 router', vendor: 'Sample Electric' },
  camera: { name: 'Home security camera CAM-1', vendor: 'Sample Electric' },
  uartFinding: {
    title: 'Root shell over UART without authentication',
    description: 'J4 on the board (an unpopulated pin header) is a UART at 115200 8N1. Pressing Enter after boot drops you into a root shell with no login.',
    reproduction: '1. Connect a 3.3V USB-UART adapter to J4 on the board\n2. `picocom -b 115200 /dev/ttyUSB0`\n3. Press Enter after boot',
  },
  ubootFinding: {
    title: 'Boot arguments can be modified via U-Boot environment variables',
    description: 'Pressing a key during the 1-second boot delay opens the U-Boot prompt, where init=/bin/sh can be appended to bootargs.',
  },
  keyFinding: {
    title: 'Shared private key embedded in firmware',
    description: 'The squashfs dumped from SPI flash contains an RSA private key in /etc/ssl/private that appears to be shared across all units.',
  },
  tasks: ['Dump SPI flash (second pass, for comparison)', 'Review web admin authentication', 'Draft the report', 'Check for JTAG'],
  uartVideoTask: 'Record a reproduction video for the UART finding',
  automation: {
    name: 'Create a verification task for critical findings',
    taskTitle: '[Urgent] Reproduce {{record.identifier}} and notify the client',
    comment: 'Created a verification task because this finding is critical.',
  },
  history: HISTORY_EN,
});
