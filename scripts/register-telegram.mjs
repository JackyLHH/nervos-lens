import { pathToFileURL } from 'node:url';
import { siteOrigin } from '../lib/site-origins.ts';

export async function registerTelegram(env, fetcher = fetch) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const username = env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '').toLowerCase();
  const secret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !username || !secret || !/^[a-zA-Z0-9_-]{1,256}$/.test(secret)) {
    throw new Error('Check TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME and TELEGRAM_WEBHOOK_SECRET.');
  }

  async function api(method, params) {
    try {
      const response = await fetcher('https://api.telegram.org/bot' + token + '/' + method, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params),
      });
      const data = await response.json();
      if (response.ok && data.ok) return data.result;
    } catch {
      // Network errors can contain the token-bearing URL.
    }
    throw new Error('Telegram ' + method + ' failed.');
  }

  const me = await api('getMe', {});
  if (me?.username?.toLowerCase() !== username) throw new Error('Token does not match TELEGRAM_BOT_USERNAME.');
  await api('setWebhook', {
    url: siteOrigin + '/api/telegram/webhook', secret_token: secret,
    allowed_updates: ['message', 'edited_message', 'channel_post', 'edited_channel_post'],
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  registerTelegram(process.env).then(() => console.log('Telegram webhook registered.')).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
