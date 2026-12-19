import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { refreshTalkPosts, resolveTalkPosts } from './talk-posts.mjs';
import { verifyTalkInputs } from './verify-talk-inputs.mjs';

const stop = Date.parse('2026-12-18T00:00:00Z');
const day = 86_400_000;
const start = stop - day;
const now = stop + 180_000;
const iso = t => new Date(t).toISOString();
const post = (id, created, extra = {}) => ({
  id, created_at: iso(created), post_number: id, topic_id: 41, topic_title: 'Older thread', post_type: 1,
  username: 'member', user_id: 11, raw: 'Update', ...extra,
});
const old = post(2, stop - 61 * day);
const page = (...latest_posts) => Response.json({ latest_posts });

function offlineJob(...args) {
  const init = 'Date.now = () => ' + (now + 1) + '; globalThis.fetch = async () => { throw Error("offline"); };';
  return spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(init),
    fileURLToPath(new URL('./talk-posts.mjs', import.meta.url)), ...args], { encoding: 'utf8' });
}

test('only original public speech, dated by creation with verified author and UTC boundary', async () => {
  const fetcher = async url => url.includes('latest.json') ? Response.json({ topic_list: { topics: [
    { id: 41, posters: [{ user_id: 11, description: 'Original Poster, Most Recent Poster' }] },
  ] } }) : page(
    post(16, stop), post(15, stop - 1, { raw: '[quote]a [quote]b[/quote]c[/quote]\n> old\nMy view.' }),
    post(14, stop - 2, { user_id: 10, updated_at: iso(now) }), post(14, stop - 2),
    post(13, stop - 3, { hidden: true }), post(12, stop - 4, { deleted_at: iso(now) }),
    post(11, stop - 5, { post_type: 2 }), post(10, stop - 6, { user_deleted: true }),
    post(9, stop - 7, { archetype: 'private_message' }), post(8, stop - 8, { raw: '[quote]only[/quote]' }),
    post(7, start, { raw: '', cooked: '<aside class="quote">other words</aside><p>Answer</p>' }),
    post(6, start - 1, { updated_at: iso(stop - 5) }), old);
  const stream = await resolveTalkPosts({ start, stop, now, fetcher });
  assert.equal(stream.complete, true);
  assert.deepEqual(stream.posts.map(p => [p.postNumber, p.text, p.isTopicAuthor]),
    [[15, 'My view.', true], [14, 'Update', false], [7, 'Answer', true]]);
});

test('hourly overlap drops a removed reply, preserves earlier days and refreshes after midnight', async () => {
  const previous = await refreshTalkPosts({ now, fetcher: async url => url.includes('latest.json')
    ? new Response(null, { status: 429 }) : page(post(9, start), post(8, start - day), old) });
  assert.equal(previous.posts[0].isTopicAuthor, null);
  const next = await refreshTalkPosts({ now, previous, fetcher: async () => page(post(11, stop), post(8, start - day)) });
  assert.deepEqual(next.posts.map(p => p.postNumber), [11, 8]);
  const later = await refreshTalkPosts({ now: now + day, previous: next, fetcher: async () => page(post(11, stop), old) });
  assert.deepEqual(later.posts.map(p => p.postNumber), [11]);
  assert.equal(later.from, iso(now - 59 * day));
  await assert.rejects(refreshTalkPosts({ now, previous, fetcher: async () => page() }), /Kept/);
  await assert.rejects(refreshTalkPosts({ now, previous, fetcher: async () => new Response(null, { status: 429 }) }), /Kept/);
});

test('an interrupted page sequence retains available replies and cannot certify full coverage', async () => {
  const previous = await refreshTalkPosts({ now, fetcher: async () => page(post(5, start), old) });
  const result = await refreshTalkPosts({ now, previous, fetcher: async url => url.includes('before=')
    ? new Response(null, { status: 429 }) : page(post(8, stop)) });
  assert.equal(result.complete, false);
  assert.deepEqual(result.posts.map(p => p.postNumber), [8, 5]);
  const loop = await resolveTalkPosts({ start, stop, now, fetcher: async () => page(post(9, start)) });
  assert.equal(loop.complete, false);
  assert.equal(loop.posts.length, 1);
});

test('verify both weeks and the daily evidence against the same file, reject mismatched content or forged links', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'talk-verify-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'talk.json');
  const data = await refreshTalkPosts({ now, fetcher: async () => page(post(9, start), post(8, start - day), old) });
  const write = () => writeFile(path, JSON.stringify(data), { mode: 0o600 });
  await write();
  const talk = { source: 'nervos-talk', repliesInWindow: 1, replyCoverage: 'complete', evidence: [{ ...data.posts[0], kind: 'reply' }] };
  const evidence = { window: { startInclusive: iso(start), endExclusive: iso(stop) }, sources: [talk] };
  const input = { end: '2026-12-17', items: data.posts.map(p => ({ ...p, day: p.publishedAt.slice(0, 10) })), gaps: [] };
  const check = () => verifyTalkInputs(path, evidence, input);
  assert.equal((await check()).repliesInBothWeeks, 2);
  input.items.pop();
  await assert.rejects(check(), /differ/);
  data.posts[0].url = 'https://example.org/';
  await write();
  await assert.rejects(check(), /Invalid Talk/);
});

test('a 14-day cache is backfilled, then the rolling 60-day cutoff advances without rescanning the whole archive', async () => {
  const previous = { complete: true, from: iso(stop - 14 * day), collectedAt: iso(stop), posts: [] };
  const limit = now - 60 * day;
  const first = await refreshTalkPosts({ now, previous, fetcher: async () => page(
    post(15, start), post(14, now - 10 * day), post(13, now - 54 * day), post(12, limit), post(11, limit - 1)) });
  assert.equal(first.from, iso(limit));
  assert.equal(first.complete, true);
  assert.deepEqual(first.posts.map(p => p.postNumber), [15, 14, 13, 12]);
  const later = await refreshTalkPosts({ now: now + 1, previous: first,
    fetcher: async () => page(post(15, start), post(14, now - 10 * day)) });
  assert.equal(later.complete, true);
  assert.deepEqual(later.posts.map(p => p.postNumber), [15, 14, 13]);
  const nextDay = await refreshTalkPosts({ now: now + day, previous: later,
    fetcher: async () => page(post(15, start), post(13, now - 54 * day)) });
  assert.equal(nextDay.complete, true);
  assert.deepEqual(nextDay.posts.map(p => p.postNumber), [15, 13]);
});

test('a 100-day Mac cache is trimmed on the next ordinary incremental pass', async () => {
  const previous = await refreshTalkPosts({ now, fetcher: async () => page(
    post(10, start), post(9, now - 60 * day), old) });
  previous.from = iso(now - 100 * day);
  previous.posts.push({ ...previous.posts[1], id: 'nervos-talk:post:8', publishedAt: iso(now - 90 * day) });
  const result = await refreshTalkPosts({ now, previous, fetcher: async () => page(post(11, stop), post(10, start), post(8, start - 1)) });
  assert.equal(result.complete, true);
  assert.equal(result.from, iso(now - 60 * day));
  assert.deepEqual(result.posts.map(p => p.postNumber), [11, 10, 9]);
});

test('long forum histories can pass 40 pages, but a source with no evidence of the cutoff stays partial', async () => {
  let pages = 0;
  const fetcher = async url => {
    if (url.includes('latest.json')) return Response.json({ topic_list: { topics: [] } });
    pages++;
    return pages > 45 ? page(old) : page(post(250 - pages, now - pages * day));
  };
  const history = await refreshTalkPosts({ now, fetcher });
  assert.equal(history.complete, true);
  assert.equal(history.posts.length, 45);
  const partial = await refreshTalkPosts({ now, fetcher: async () => page(post(300 - ++pages, now)) });
  assert.equal(partial.complete, false);
  assert.equal(partial.posts.length, 140);
});

test('failed collectors age out expired text and keep the last observation and in-window records', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'talk-retention-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'cache.json');
  const snapshot = await refreshTalkPosts({ now, fetcher: async () => page(
    post(10, start), post(9, now - 60 * day), old) });
  await writeFile(path, JSON.stringify(snapshot), { mode: 0o600 });
  const cached = await resolveTalkPosts({ path, now: now + 1, start: now - 60 * day, stop });
  assert.equal(cached.complete, false);
  assert.deepEqual(cached.posts.map(p => p.postNumber), [10]);
  const result = offlineJob('--out', path);
  assert.equal(result.status, 1);
  const saved = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(saved.collectedAt, snapshot.collectedAt);
  assert.equal(saved.complete, false);
  assert.deepEqual(saved.posts.map(p => p.postNumber), [10]);
});

test('freezing a daily input still selects only its two UTC weeks, and an expired edge cannot look complete', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'talk-freeze-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const cache = join(dir, 'cache.json');
  const snapshot = await refreshTalkPosts({ now, fetcher: async () => page(
    post(15, stop), post(14, start), post(13, stop - 14 * day), post(12, stop - 14 * day - 1),
    post(11, now - 55 * day), post(10, now - 60 * day), old) });
  await writeFile(cache, JSON.stringify(snapshot), { mode: 0o600 });
  const freeze = async (end, status) => {
    const dest = join(dir, end + '.json');
    const result = offlineJob('--freeze', dest, '--end', end, '--cache', cache);
    assert.equal(result.status, status, result.stderr);
    return JSON.parse(await readFile(dest, 'utf8'));
  };
  const today = await freeze('2026-12-17', 0);
  assert.equal(today.complete, true);
  assert.deepEqual(today.posts.map(p => p.postNumber), [14, 13]);
  const clipped = await freeze(iso(stop - 51 * day).slice(0, 10), 2);
  assert.equal(clipped.complete, false);
  assert.deepEqual(clipped.posts.map(p => p.postNumber), [11]);
});
