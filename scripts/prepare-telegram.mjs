// Read one completed UTC day for the private editorial job. No public API exposes messages.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { get, list } from '@vercel/blob';
import { telegramChatIds, telegramPrefix } from '../lib/telegram-webhook.ts';
import { automated, writePrivate } from './prepare-sentiment.mjs';

export async function prepareTelegram(day, ids, storage = { get, list }) {
  const start = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== day
      || start + 86400000 > Date.now()) throw new Error('Expected a completed UTC day.');

  const chats = [];
  const authors = new Set();
  let messageCount = 0;
  for (const id of ids) {
    const prefix = telegramPrefix + day + '/' + id + '/';
    const messages = [];
    let type;
    let cursor;
    do {
      const page = await storage.list({ prefix, cursor, limit: 16 });
      const entries = await Promise.all(page.blobs.map(async ({ pathname }) => {
        const file = await storage.get(pathname, { access: 'private', useCache: false });
        if (file?.statusCode !== 200) throw new Error('Missing private message.');
        return new Response(file.stream).json();
      }));
      for (const entry of entries) {
        if (automated(entry.message, entry.message.text)) continue;
        type = entry.chatType;
        messages.push(entry.message);
        if (entry.message.from_id) authors.add(entry.message.from_id);
      }
      cursor = page.cursor;
    } while (cursor);
    if (!messages.length) continue;
    messages.sort((a, b) => a.date_unixtime - b.date_unixtime || a.id - b.id);
    messageCount += messages.length;
    chats.push({ id, type: 'private_' + type, messages });
  }
  return { day, messageCount, participantCount: authors.size, chats };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { end: { type: 'string' }, out: { type: 'string' } } });
    const ids = telegramChatIds();
    const day = await prepareTelegram(values.end, ids);
    await writePrivate(values.out, day);
    console.log(`Prepared ${day.messageCount} messages from ${day.chats.length} of ${ids.size} chats. Check coverage before publication.`);
  } catch {
    console.error('Cannot prepare Telegram. Check --end, --out, TELEGRAM_CHAT_IDS and private Blob access.');
    process.exitCode = 1;
  }
}
