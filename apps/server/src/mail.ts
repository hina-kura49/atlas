import { env } from './env.js';

// メールは Resend の API で送る。鍵がないとき（手元など）は送らずに記録へ出す
export const sendMail = async (message: { to: string; subject: string; text: string; replyTo?: string }): Promise<void> => {
  if (!env.resendApiKey) {
    console.log(`[mail] 送信の鍵がないので送りません: to=${message.to} subject=${message.subject}\n${message.text}`);
    return;
  }
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.resendApiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.mailFrom, to: [message.to], subject: message.subject, text: message.text, reply_to: message.replyTo }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(`[mail] 送れませんでした: ${response.status} ${(await response.text()).slice(0, 300)}`);
  } catch (error) {
    console.error('[mail] 送れませんでした', error);
  }
};
