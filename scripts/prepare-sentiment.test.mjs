import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepareSentiment, telegramDayCounts, telegramItems, telegramWindowCounts, writePrivate } from './prepare-sentiment.mjs';

const end = '2026-12-16';
const day = '2026-12-16T23:59:59Z';
const now = Date.parse('2026-12-17T00:00:00Z');
const week = { start: Date.parse('2026-12-10T00:00:00Z'), stop: now };
const x = { source: 'x', id: 'x:42', title: 'A price call', url: 'https://x.com/a/status/42',
  author: 'a', likeCount: 4, replyCount: 2, publishedAt: day };
const talk = { source: 'nervos-talk', id: 'nervos-talk:81', title: 'A topic', publishedAt: day, url: 'https://talk.nervos.org/t/81' };
const reddit = { source: 'reddit', id: 'reddit:abc', title: 'News', publishedAt: day, url: 'https://www.reddit.com/r/NervosNetwork/comments/abc/' };
const analysis = { topics: ['CKB price'], sentiment: 'positive', emotion: 'optimism', sentimentTarget: 'market',
  isPromotion: true, confidence: 'medium' };

function fixture({ sites = [x, talk, reddit], extra = {} } = {}) {
  const origins = { 'grok-x/published': 'x', 'nervos-talk?scope=combined': 'nervos-talk', reddit: 'reddit' };
  const calls = [];
  return { calls, fetcher: async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, 'error');
    const source = origins[url.split('/api/')[1]];
    if (source) return Response.json({ items: sites.filter(s => s.source === source), asOf: new Date(now).toISOString() });
    if (Object.hasOwn(extra, url)) return Response.json(extra[url]);
    return new Response('Refused', { status: 403 });
  } };
}

test('joins private X labels to the entire valid sample, including calls and complaints', async () => {
  const sites = Array.from({ length: 80 }, (_, i) => ({
    ...x, id: 'x:' + (i + 1), url: 'https://x.com/a/status/' + (i + 1), title: i ? x.title : 'A complaint',
  }));
  const result = await prepareSentiment({ end, now, ...fixture({ sites: [...sites, x] }),
    xRows: [{ post_id: x.id, analysis: JSON.stringify({ ...analysis, secret: 'private' }) }] });
  assert.equal(result.items.length, 80);
  assert.deepEqual(result.items.find(i => i.id === x.id).xAnalysis, analysis);
  assert.equal(result.items.find(i => i.id === x.id).engagement, 6);
  assert.equal(result.items.find(i => i.id === 'x:1').text, 'A complaint');
  assert.ok(result.gaps.includes('x:summary-only'));
  assert.ok(result.partial);
});

test('uses seven inclusive UTC dates or a prior week, never an incomplete day', async () => {
  const sites = ['2026-12-10T00:00:00Z', '2026-12-17T00:00:00Z', '2026-12-03T00:00:00Z', '2026-12-02T23:59:59Z']
    .map((publishedAt, n) => ({ ...x, publishedAt, id: 'x:' + (n + 1), url: 'https://x.com/a/status/' + (n + 1) }));
  const opts = { end, now, ...fixture({ sites }) };
  assert.deepEqual((await prepareSentiment(opts)).items.map(i => i.day), ['2026-12-10']);
  assert.deepEqual((await prepareSentiment({ ...opts, prior: true })).items.map(i => i.day), ['2026-12-03', '2026-12-10']);
  await assert.rejects(prepareSentiment({ ...opts, now: now - 1 }), /completed UTC/);
  await assert.rejects(prepareSentiment({ ...opts, end: '2026-02-30' }), /completed UTC/);
});

test('Talk pagination replaces topic titles and adds timed replies on old topics without counting quotations', async () => {
  const base = { created_at: day, post_type: 1, topic_id: 81, topic_title: talk.title, raw: 'Full post' };
  const opts = fixture({ extra: {
    'https://talk.nervos.org/posts.json': { latest_posts: [
      { ...base, id: 90, post_number: 1 }, { ...base, id: 89, hidden: true, post_number: 2 },
    ] },
    'https://talk.nervos.org/posts.json?before=89': { latest_posts: [
      { ...base, id: 88, post_number: 30, topic_id: 5, raw: '[quote]Other voice[/quote] My concern.' },
      { ...base, id: 87, post_number: 1, created_at: '2026-12-09T23:59:59Z' },
    ] },
  } });
  const { items, gaps } = await prepareSentiment({ ...opts, end, now });
  const forum = items.filter(i => i.source === 'nervos-talk');
  assert.equal(forum.length, 2);
  assert.equal(forum[0].text, 'A topic\nFull post');
  assert.equal(forum[1].text, 'My concern.');
  assert.equal(forum[1].url, 'https://talk.nervos.org/t/5/30');
  assert.ok(!gaps.includes('nervos-talk:partial-stream'));
});

test('Reddit refuses arbitrary hosts and does not retry after access is refused', async () => {
  const opts = fixture({ sites: [reddit,
    { ...reddit, id: 'reddit:def', url: reddit.url.replace('abc', 'def') },
    { ...reddit, id: 'reddit:xyz', url: 'https://unknown.invalid/xyz/' },
    { ...reddit, id: 'reddit:est', url: reddit.url.replace('abc', 'est'), publishedAtEstimated: true },
  ] });
  const { items, gaps } = await prepareSentiment({ ...opts, end, now });
  assert.equal(items.length, 2);
  assert.equal(opts.calls.filter(u => u.startsWith('https://www.reddit.com/')).length, 1);
  assert.ok(!opts.calls.some(u => u.includes('unknown.invalid')));
  assert.ok(gaps.includes('reddit:headline-only'));
  assert.ok(gaps.includes('reddit:uncertain-records'));
});

test('Reddit captures available text and nested replies within the period', async () => {
  const created_utc = Date.parse(day) / 1000;
  const opts = fixture({ sites: [reddit], extra: { [reddit.url + '.json']: [
    { data: { children: [{ data: { id: 'abc', created_utc, selftext: 'Feedback', author: 'op' } }] } },
    { data: { children: [{ kind: 't1', data: { id: 'abc1', created_utc, body: '[deleted]', replies: { data: { children: [
      { kind: 't1', data: { id: 'abc2', body: 'Agreed', created_utc } },
      { kind: 't1', data: { id: 'abc3', body: 'Too late', created_utc: created_utc + 1 } },
    ] } } } }] } },
  ] } });
  const result = await prepareSentiment({ ...opts, end, now });
  assert.deepEqual(result.items.map(i => i.text), ['News\nFeedback', 'Agreed']);
  assert.ok(!result.gaps.includes('reddit:headline-only'));
});

test('a Reddit link post without a body informs topics while its comments retain context', async () => {
  const created_utc = Date.parse(day) / 1000;
  const opts = fixture({ sites: [reddit], extra: { [reddit.url + '.json']: [
    { data: { children: [{ data: { id: 'abc', created_utc, selftext: '', author: 'op' } }] } },
    { data: { children: [{ kind: 't1', data: { id: 'abc1', created_utc, body: 'Agreed' } }] } },
  ] } });
  const result = await prepareSentiment({ ...opts, end, now });
  assert.ok(result.gaps.includes('reddit:headline-only'));
  assert.equal(result.items.find(i => i.id === 'reddit:abc').context, undefined);
  assert.equal(result.items.find(i => i.id === 'reddit:comment:abc1').context, 'News');
});

test('Telegram day counts include media once, never use it for mood, and deduplicate authors across groups', () => {
  const message = { type: 'message', id: 1, from_id: 'user1', date: end + 'T00:00:00Z', text: 'Hello' };
  const media = { ...message, id: 2, from_id: 'user2', text: '', photo: 'photo.jpg' };
  const group = { type: 'public_supergroup', id: 10, messages: [
    message, media, { ...media, id: 3, from_is_bot: true }, { ...message, id: 4, type: 'service' },
    { ...message, id: 5, date: '2026-12-15T23:59:59Z' }, { ...message, id: 6, date: '2026-12-17T00:00:00Z' },
  ] };
  const chats = [group, group, { ...group, id: 11, messages: [message] }];
  assert.deepEqual(telegramDayCounts(chats, end, now), {
    date: end, messageCount: 3, participantCount: 2, textCount: 2, missingSenderCount: 0,
  });
  assert.equal(telegramItems(chats, { start: Date.parse(message.date), stop: now }).length, 2);
  assert.throws(() => telegramDayCounts(chats, end, now - 1), /completed UTC/);
});

test('one person counts once per window across dates, groups and overlapping media exports', () => {
  const date = offset => new Date(Date.parse(end) - offset * 86400000).toISOString().slice(0, 10);
  const post = (id, offset, from_id) => ({ type: 'message', id, date: date(offset) + 'T12:00:00Z', from_id, text: 'test' });
  const a = { id: 10, type: 'public_supergroup', messages: [
    post(1, 0, 'same'), post(2, 6, 'same'), post(3, 7, 'earlier'), post(4, 29, 'older'), post(5, 30, 'expired'),
    post(6, 3, 'unpublished'), { ...post(7, 6, 'robot'), is_bot: true },
  ] };
  const b = { ...a, id: 11, messages: [post(1, 0, 'same'), { ...post(2, 6, 'media'), text: '', photo: true }] };
  const chats = [a, b, a];
  const [latest, ...prior] = [0, 6, 7, 29, 30].map(d => telegramDayCounts(chats, date(d), now));
  const counts = telegramWindowCounts(chats, latest, prior, now);
  assert.deepEqual(counts, { through: end, last7Days: { count: 2, matchedDays: 2 }, last30Days: { count: 4, matchedDays: 4 } });
  // Reject incomplete historical replays. Never sum participants, even if a file disappeared.
  prior[0].participantCount++;
  prior[1].messageCount++;
  assert.deepEqual(telegramWindowCounts(chats, latest, prior, now).last30Days, { count: 2, matchedDays: 2 });
  assert.deepEqual(telegramWindowCounts([], latest, prior, now).last7Days, { count: null, matchedDays: 0 });
});

test('consented local exports deduplicate per chat and pseudonymise across chats within a run', () => {
  const msg = { id: 1, date_unixtime: week.start / 1000, from: 'Alice', from_id: 'user9876', type: 'message',
    text: ['Token ', { type: 'bold', text: 'price' }] };
  const chat = { id: 99, type: 'public_supergroup', name: 'Group', messages: [
    msg, msg, { ...msg, id: 2, from: 'ExampleBot' }, { ...msg, id: 3, text: 'Kindly move price/trading discussion' },
    { ...msg, id: 4, type: 'service' }, { ...msg, id: 5, text: '谨防诈骗' },
    { ...msg, id: 6, date_unixtime: week.stop / 1000 }, { ...msg, id: 7, via_bot: 'Test' },
    { ...msg, id: 8, text: 'I am frustrated', reply_to_message_id: 1 },
  ] };
  const items = telegramItems([chat, { ...chat, id: 100, messages: [msg] }], week);
  assert.equal(items.length, 3);
  assert.equal(items[0].text, 'Token price');
  assert.equal(items[1].replyTo, items[0].id);
  assert.equal(items[0].author, items[2].author);
  assert.notEqual(items[0].id, items[2].id);
  assert.notEqual(items[0].author, telegramItems([chat], week)[0].author);
  assert.doesNotMatch(JSON.stringify(items), /user9876|Alice|Group/);
  assert.throws(() => telegramItems([{ ...chat, type: 'personal_chat' }], week));
});

test('evidence files are owner-only, cannot overwrite files or be written to the checkout', async () => {
  const d = await mkdtemp(join(tmpdir(), 'lens-private-'));
  const path = join(d, 'evidence.json');
  try {
    await writePrivate(path, { items: [] });
    assert.equal((await stat(path)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { items: [] });
    await assert.rejects(writePrivate(path, {}), { code: 'EEXIST' });
    await assert.rejects(writePrivate('scripts/prepare-sentiment.test.mjs', {}), /outside the repository/);
  } finally {
    await rm(d, { recursive: true });
  }
});

test('offline snapshots never make network calls and still mark missing text and comments', async () => {
  const snapshots = Object.fromEntries([x, talk, reddit].map(item => [
    item.source, { items: [item], asOf: new Date(now).toISOString() },
  ]));
  const opts = fixture();
  const result = await prepareSentiment({ end, now, snapshots, ...opts });
  assert.equal(opts.calls.length, 0);
  assert.equal(result.items.length, 3);
  assert.ok(result.gaps.includes('nervos-talk:headline-only'));
  assert.ok(result.gaps.includes('nervos-talk:partial-stream'));
  assert.ok(result.gaps.includes('reddit:headline-only'));
  assert.ok(result.gaps.includes('reddit:partial-comments'));
});

test('frozen Talk replies use their UTC day, distinguish author updates and never revive the old topic', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-talk-'));
  try {
    const talkPostsPath = join(dir, 'posts.json');
    const topic = { ...talk, author: 'Builder', publishedAt: '2026-12-01T00:00:00Z', updatedAt: day };
    const asOf = new Date(now).toISOString();
    const snapshots = { x: { items: [], asOf }, reddit: { items: [], asOf }, 'nervos-talk': { items: [topic], asOf } };
    const reply = (id, postNumber, author, publishedAt) => ({
      id: 'nervos-talk:post:' + id, source: 'nervos-talk', topicId: 81, postNumber,
      url: talk.url + '/' + postNumber, publishedAt, author, isTopicAuthor: null, context: topic.title,
      text: 'A follow-up ' + postNumber, engagement: 0,
    });
    const posts = [
      reply(111, 3, 'viewer', '2026-12-09T23:59:59.999Z'),
      reply(112, 4, 'viewer', '2026-12-10T00:00:00.000Z'),
      reply(113, 5, 'builder', '2026-12-16T23:59:59.999Z'),
      reply(114, 6, 'viewer', asOf),
    ];
    await writePrivate(talkPostsPath, { version: 1, collectedAt: new Date(now + 1_000).toISOString(),
      from: '2026-12-03T00:00:00.000Z', complete: true, posts });
    const opts = { end, now: now + 1_000, snapshots, talkPostsPath, ...fixture() };
    const { items, gaps } = await prepareSentiment(opts);
    assert.deepEqual(items.map(i => [i.day, i.id, i.isTopicAuthor, i.url]), [
      ['2026-12-10', posts[1].id, false, posts[1].url], [end, posts[2].id, true, posts[2].url],
    ]);
    assert.equal(items[1].context, topic.title);
    assert.equal(items[1].text, posts[2].text);
    assert.ok(!gaps.some(gap => gap.startsWith('nervos-talk:')));
    const prior = await prepareSentiment({ ...opts, prior: true });
    assert.deepEqual(prior.items.map(i => i.id), posts.slice(0, 3).map(p => p.id));
    assert.deepEqual(opts.calls, []);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('CLI accepts three production snapshots and 16 overlapping chat files, refusing invalid inputs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-offline-'));
  try {
    const script = fileURLToPath(new URL('./prepare-sentiment.mjs', import.meta.url));
    const publishedAt = '2020-12-16T23:59:59Z';
    const args = ['--end', '2020-12-16'];
    for (const [flag, row] of [['x', x], ['forum', talk], ['reddit', reddit]]) {
      const path = join(dir, flag + '.json');
      await writeFile(path, JSON.stringify({ asOf: '2020-12-17T00:00:01Z', items: [{ ...row, publishedAt }] }));
      args.push('--' + flag + '-snapshot', path);
    }
    const path = join(dir, 'chat.json');
    await writeFile(path, JSON.stringify({ id: 1, type: 'public_supergroup',
      messages: [{ type: 'message', id: 2, date: publishedAt, text: 'A message' }] }));
    for (let i = 0; i < 16; i++) args.push('--telegram', path);
    const run = (out, extra = []) => spawnSync(process.execPath, [script, ...args, '--out', join(dir, out), ...extra], { encoding: 'utf8' });
    const result = run('ok.json');
    assert.equal(result.status, 0, result.stderr);
    const { items } = JSON.parse(await readFile(join(dir, 'ok.json'), 'utf8'));
    assert.equal(items.length, 4);
    assert.equal(items.filter(item => item.source === 'telegram').length, 1);
    const posts = join(dir, 'posts.json');
    await writePrivate(posts, { version: 1, from: '2020-12-10T00:00:00.000Z', collectedAt: '2020-12-17T00:00:01.000Z',
      complete: false, posts: [{ id: 'nervos-talk:post:914', source: 'nervos-talk', topicId: 89, postNumber: 3,
        url: 'https://talk.nervos.org/t/89/3', author: 'Developer', isTopicAuthor: true, context: 'An old topic',
        publishedAt: '2020-12-16T22:00:00.000Z', text: 'Released an update', engagement: 1 }] });
    const partial = run('partial.json', ['--talk-posts', posts]);
    assert.equal(partial.status, 0, partial.stderr);
    const enriched = JSON.parse(await readFile(join(dir, 'partial.json'), 'utf8'));
    assert.equal(enriched.items.length, 5);
    assert.equal(enriched.items.find(i => i.id === 'nervos-talk:post:914').isTopicAuthor, true);
    assert.ok(enriched.gaps.includes('nervos-talk:partial-stream'));
    assert.equal(run('excess.json', ['--telegram', path]).status, 1);
    await writeFile(join(dir, 'x.json'), JSON.stringify({ items: [talk], asOf: publishedAt }));
    assert.match(run('wrong-source.json').stderr, /production API snapshot for x/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('one private bundle shares counts and text across jobs and flags partial imports', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lens-bundle-'));
  try {
    const script = fileURLToPath(new URL('./prepare-sentiment.mjs', import.meta.url));
    const file = join(dir, 'bundle.json');
    const msg = { type: 'message', id: 1, date: '2020-12-16T23:59:59Z', text: 'A point', from_id: 'user23' };
    const first = { id: 10, type: 'public_supergroup', messages: [msg, msg, { ...msg, id: 3, text: 'Nervos Lens test' }] };
    const second = { id: 20, type: 'private_supergroup', messages: [msg, { ...msg, id: 2, text: '', media_type: 'photo' }] };
    const input = { version: 1, end: '2020-12-16', partial: true, chats: [first, second] };
    await writePrivate(file, input);
    const args = ['--end', input.end, '--telegram-bundle', file];
    const run = (out, extra) => spawnSync(process.execPath, [script, ...args, '--out', join(dir, out), ...extra], { encoding: 'utf8' });
    const daily = run('daily.json', ['--telegram-only']);
    assert.equal(daily.status, 0, daily.stderr);
    const result = JSON.parse(await readFile(join(dir, 'daily.json')));
    assert.deepEqual(result.telegramDay, { date: input.end, messageCount: 3, participantCount: 1, textCount: 2, missingSenderCount: 0 });
    const history = [];
    for (const date of ['2020-12-02', '2020-11-30']) {
      const path = join(dir, date + '.json');
      await writePrivate(path, { ...input, end: date, chats: [{ ...first, messages: [
        { ...msg, from_id: 'wrong-day' }, { ...msg, id: 5, date: date + 'T00:00:00Z', text: 'history-only' },
      ] }] });
      history.push('--telegram-history', path);
    }
    const withHistory = run('counts.json', ['--telegram-only', ...history]);
    assert.equal(withHistory.status, 0, withHistory.stderr);
    const counted = JSON.parse(await readFile(join(dir, 'counts.json')));
    assert.deepEqual(counted.telegramWindowParticipants.last30Days, { count: 1, matchedDays: 1 });
    assert.equal(JSON.stringify(counted).includes('history-only'), false);
    assert.equal(run('bad-date.json', ['--telegram-only', ...history.slice(2), ...history.slice(0,2)]).status, 1);
    const paths = [];
    for (const [flag, row] of [['x', x], ['forum', talk], ['reddit', reddit]]) {
      const path = join(dir, flag + '.json');
      await writeFile(path, JSON.stringify({ asOf: '2020-12-17T00:00:01Z', items: [{ ...row, publishedAt: msg.date }] }));
      paths.push('--' + flag + '-snapshot', path);
    }
    const all = run('sentiment.json', paths);
    assert.equal(all.status, 0, all.stderr);
    const merged = JSON.parse(await readFile(join(dir, 'sentiment.json')));
    assert.ok(merged.partial && merged.gaps.includes('telegram:partial'));
    assert.equal(merged.items.filter(item => item.source === 'telegram').length, result.telegramDay.textCount);
    assert.equal(JSON.stringify(merged).includes('user23'), false);
    assert.equal(run('ambiguous.json', ['--telegram-only', '--telegram', file]).status, 1);
    await writeFile(file, JSON.stringify({ ...input, end: '2020-12-15' }));
    assert.match(run('wrong.json', ['--telegram-only']).stderr, /wrong reporting date/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Reddit search coverage and pending reviews produce independent evidence gaps', async () => {
  for (const [searchCoverage, pendingReviews, searchGap, pendingGap] of [
    ['normal', 2, false, true], ['limited', 0, true, false], ['limited', 1, true, true],
    ['unknown', null, true, false], ['normal', 0, false, false],
  ]) {
    const { gaps } = await prepareSentiment({ end, now, ...fixture(), snapshots: {
      reddit: { items: [reddit], lastCollectedAt: new Date(now).toISOString(),
        searchCoverage, pendingReviews, coverageLimited: searchGap || pendingGap },
    } });
    assert.equal(gaps.includes('reddit:limited-search'), searchGap);
    assert.equal(gaps.includes('reddit:pending-review'), pendingGap);
  }
});
