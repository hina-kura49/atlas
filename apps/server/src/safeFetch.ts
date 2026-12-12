import { lookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import { env } from './env.js';

// 利用者が書いた URL へ送るときに、社内・ループバック・クラウドのメタデータの宛先へ届かないようにする
const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv4');
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(network, prefix, 'ipv6');
}

export const isBlockedAddress = (address: string): boolean => {
  const family = isIP(address);
  if (family === 0) return true;
  if (family === 4) return blocked.check(address, 'ipv4');
  // ::ffff:a.b.c.d の形は中の IPv4 で判断する。BlockList に ::ffff:0:0/96 を入れると IPv4 がすべて当たってしまう。
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return blocked.check(mapped, 'ipv4');
  if (/^::ffff:/i.test(address)) return true;
  return blocked.check(address, 'ipv6');
};

// 名前解決のたびに確かめるので、DNS rebinding でも内側へは届かない
const guardedAgent = new Agent({
  connect: {
    lookup: (hostname, options, callback) => {
      lookup(hostname, { ...options, all: true }, (error, addresses) => {
        if (error) return callback(error, []);
        const list = addresses as { address: string; family: number }[];
        const bad = list.find((entry) => isBlockedAddress(entry.address));
        if (bad || list.length === 0) return callback(new Error(`宛先 ${hostname} は許可されていません`), []);
        callback(null, list);
      });
    },
  },
});

export const assertSendableUrl = (raw: string): URL => {
  const url = URL.parse(raw);
  if (!url) throw new Error('URL が正しくありません');
  const allowed = env.production ? ['https:'] : ['https:', 'http:'];
  if (!allowed.includes(url.protocol)) throw new Error('https:// の URL だけ送れます');
  if (url.username || url.password) throw new Error('URL に認証情報は入れられません');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isBlockedAddress(host)) throw new Error('この宛先には送れません');
  return url;
};

export const safePost = async (raw: string, body: string, headers: Record<string, string>): Promise<number> => {
  const url = assertSendableUrl(raw);
  const response = await fetch(url, {
    method: 'POST',
    body,
    headers: { 'content-type': 'application/json', 'user-agent': 'ReflexAtlas-Webhook/1', ...headers },
    redirect: 'manual',
    dispatcher: guardedAgent,
    signal: AbortSignal.timeout(10_000),
  }).catch((error: Error & { cause?: Error }) => {
    throw new Error(error.cause?.message ?? error.message);
  });
  await response.body?.cancel();
  return response.status;
};
