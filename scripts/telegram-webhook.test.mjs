import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { receiveTelegram, telegramChatIds } from '../lib/telegram-webhook.ts';
import { writePrivate } from './prepare-sentiment.mjs';
import { prepareTelegram } from './prepare-telegram.mjs';
import { registerTelegram } from './register-telegram.mjs';

const day = '2025-05-12';
const date = Date.parse(day + 'T23:59:59Z') / 1000;
const message = {
  message_id: 7, date, chat: { id: -20, type: 'supergroup' },
  from: { id: 876543210, is_bot: false, username: 'private_user' }, text: 'first',
};
const secret = 'test-secret';
process.env.TELEGRAM_WEBHOOK_SECRET = secret;
process.env.TELEGRAM_CHAT_IDS = ' -20, -30, -40 ';

function fixture() {
  const files = new Map();
  const storage = {
    async put(path, body, options) {
      assert.equal(options.access, 'private');
      assert.equal(options.addRandomSuffix, false);
      if (files.has(path) && options.ifMatch !== files.get(path)) throw new Error('Conflict');
      files.set(path, body);
    },
    async get(path, options) {
      assert.equal(options.access, 'private');
      assert.equal(options.useCache, false);
      if (!files.has(path)) return null;
      return { statusCode: 200, stream: new Response(files.get(path)).body, blob: { etag: files.get(path) } };
    },
    async list({ prefix, cursor = 0 }) {
      const paths = [...files.keys()].filter(path => path.startsWith(prefix));
      return {
        blobs: paths.slice(cursor, cursor + 1).map(pathname => ({ pathname })),
        cursor: paths.length > cursor + 1 ? cursor + 1 : undefined,
      };
    },
  };
  async function send(update, token = secret) {
    const request = new Request('https://example.org', {
      method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': token },
      body: JSON.stringify({ update_id: 1, ...update }),
    });
    return (await receiveTelegram(request, storage)).status;
  }
  return { files, storage, send };
}

test('requires webhook authentication and configured chat IDs, then ignores unrelated events', async () => {
  const { files, send } = fixture();
  assert.equal(await send({ message }, ''), 403);
  assert.equal(await send({ message }, 'bad-secret!'), 403);
  const allowed = process.env.TELEGRAM_CHAT_IDS;
  try {
    delete process.env.TELEGRAM_CHAT_IDS;
    assert.equal(await send({ message }), 503);
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    assert.equal(await send({ message }, ''), 503);
  } finally {
    process.env.TELEGRAM_WEBHOOK_SECRET = secret;
    process.env.TELEGRAM_CHAT_IDS = allowed;
  }
  assert.throws(() => telegramChatIds('-20,unknown'));
  for (const change of [
    { chat: { id: -21, type: 'group' } }, { chat: { id: -20, type: 'private' } },
    { from: { is_bot: true } }, { via_bot: { id: 1 } }, { is_automatic_forward: true },
    { text: undefined, new_chat_members: [{}] },
  ]) assert.equal(await send({ message: { ...message, ...change } }), 204);
  assert.equal(files.size, 0);
});

test('failed writes request retry, duplicates and stale edits keep the latest version', async () => {
  const { storage, files, send } = fixture();
  const put = storage.put;
  storage.put = async () => { throw new Error('unavailable'); };
  assert.equal(await send({ message }), 503);
  storage.put = put;
  assert.equal(await send({ message }), 204);
  const edited = { ...message, edit_date: date + 5, text: 'edited' };
  assert.equal(await send({ edited_message: edited, update_id: 8 }), 204);
  assert.equal(await send({ edited_message: { ...edited, text: 'earlier' }, update_id: 7 }), 204);
  assert.equal(await send({ message }), 204);
  assert.equal(files.size, 1);
  const [body] = files.values();
  assert.equal(JSON.parse(body).message.text, 'edited');
  assert.doesNotMatch(body, /private_user|876543210|test-secret/);
});

test('daily UTC evidence counts media, deduplicates people and feeds the private sentiment job', async () => {
  const { storage, send } = fixture();
  await send({ message });
  await send({ message: { ...message, message_id: 8, text: undefined, photo: [{}] } });
  await send({ message: { ...message, message_id: 10, text: 'Prove you are human' } });
  await send({ message: { ...message, message_id: 9, date: date + 1 } });
  await send({ message: { ...message, chat: { id: -30, type: 'group' } } });
  await send({ channel_post: { message_id: 7, date, chat: { id: -40, type: 'channel' }, caption: 'news', photo: [{}] } });
  const result = await prepareTelegram(day, telegramChatIds(), storage);
  assert.equal(result.messageCount, 4);
  assert.equal(result.participantCount, 1);
  assert.equal(result.chats.length, 3);
  assert.equal((await prepareTelegram(day, new Set([-30]), storage)).messageCount, 1);
  const dir = await mkdtemp(join(tmpdir(), 'telegram-'));
  try {
    const input = join(dir, 'day.json');
    const out = join(dir, 'input.json');
    await writePrivate(input, result);
    const run = spawnSync(process.execPath, ['scripts/prepare-sentiment.mjs', '--telegram-only',
      '--end', day, '--telegram', input, '--out', out], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const { items } = JSON.parse(await readFile(out, 'utf8'));
    assert.equal(items.length, 3);
    assert.equal(new Set(items.filter(item => item.author).map(item => item.author)).size, 1);
    assert.ok(items.some(item => item.text === 'news' && !item.author));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('registration checks bot identity before changing the webhook', async () => {
  const env = { TELEGRAM_BOT_TOKEN: 'fake', TELEGRAM_BOT_USERNAME: '@LensBot', TELEGRAM_WEBHOOK_SECRET: secret };
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push({ method: url.split('/').at(-1), data: JSON.parse(options.body) });
    return Response.json({ ok: true, result: { username: 'lensbot' } });
  };
  await assert.rejects(registerTelegram({ ...env, TELEGRAM_BOT_USERNAME: 'other' }, fetcher));
  await registerTelegram(env, fetcher);
  assert.deepEqual(calls.map(c => c.method), ['getMe', 'getMe', 'setWebhook']);
  assert.equal(calls[2].data.secret_token, secret);
  assert.ok(calls[2].data.url.endsWith('/api/telegram/webhook'));
});
