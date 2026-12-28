import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import registry from '../data/project-registry.json' with { type: 'json' };
import { preserveAnalysis } from './preserve-analysis.mjs';

const day = '2026-12-18', now = Date.parse('2026-12-19T00:45:00Z');
const url = 'https://talk.nervos.org/t/1/2';
const activity = { x: 8, reddit: 0, redditPartial: false, redditEstimated: false, topics: 0, replies: 1, repliesPartial: false };
const notes = { topics: [], followUps: [{ id: 'update', question: 'Unpublished here?', status: 'updated', sources: [url] }] };
const today = { start: day, end: day, sample: 10, sources: ['x'], days: 1, market: 'Mixed', ecosystem: 'Neutral',
  topics: [{ name: 'Fiber payments', trend: null }], mood: { positive: 43, neutral: 35, negative: 22 }, note: 'omit' };
const edition = {
  publication: 'Nervos Lens', reportingDate: day, windowStart: day + 'T00:00:00Z',
  windowEnd: '2026-12-19T00:00:00Z', generatedAt: '2026-12-19T00:35:00Z',
  market: { closeUsd: 0.00123, hashRatePhs: null, marketCapUsd: 12345678 },
  topStory: { detail: 'CKAutomata in the briefing', urls: [url], category: 'DAOs & Funding' },
  highlights: [{ category: 'Others', detail: 'A public detail', urls: [url] }],
  sentiment: { end: day, partial: true, gaps: ['telegram:partial'], today,
    week: { ...today, start: '2026-12-12', sample: 99, topics: [{ name: 'Weekly only', trend: null }] } },
  telegram: { date: day, messageCount: 6, participantCount: 2, paragraphs: ['PagePay here', 'PagePay there'] },
};

const post = { source: 'x', id: 'x:2', title: 'PagePay news', publishedAt: '2026-12-19T01:00:00+03:00',
  author: 'privatehandle', url: 'https://x.com/privatehandle/status/2' };
const reply = { id: 73, postNumber: 2, publishedAt: day, url, summary: 'PagePay shipped', isTopicAuthor: true };
const talk = { id: 'nervos-talk:1', source: 'nervos-talk', url: 'https://talk.nervos.org/t/1',
  title: 'CKAutomata', publishedAt: '2025-01-01', talkReplies: [reply, reply] };
const api = {
  '/api/grok-x/published': { items: [post, post, { ...post, id: 'x:4', publishedAt: edition.windowEnd }] },
  '/api/reddit': { items: [] },
  '/api/nervos-talk?scope=activity': { items: [talk], collection: { complete: true } },
};

async function fixture(t) {
  const repo = await mkdtemp(join(tmpdir(), 'lens-stats-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const folder = join(repo, '2026', '12', day);
  await mkdir(folder, { recursive: true });
  const file = join(folder, 'Nervos-Today-' + day + '.json');
  const output = join(folder, 'analysis.json');
  const put = data => writeFile(file, JSON.stringify(data));
  const read = async () => JSON.parse(await readFile(output));
  await put(edition);
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    const path = url.replace(/^https:\/\/nervoslens\.top/, '');
    assert.ok(Object.hasOwn(api, path));
    calls.push(path);
    return Response.json({ ...api[path], status: 'active', lastCollectedAt: edition.windowEnd });
  };
  const run = (issues = [], fetch = fetcher) => preserveAnalysis(repo, fetch, { now, issues });
  return { repo, put, read, run, output, calls, fetcher };
}

test('published mode recognizes later additions and leaves archived days unchanged', async t => {
  const { repo, put, read, output, fetcher } = await fixture(t);
  const added = { day, name: 'ArchiveFixture', aliases: ['ArchiveBeta'], sources: [url] };
  const published = { ...registry, entries: [...registry.entries, added] };
  const requests = [];
  const fetchPublished = async (uri, options) => {
    if (!uri.startsWith('https://raw.githubusercontent.com/')) return fetcher(uri, options);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    requests.push(uri);
    return Response.json(published);
  };
  await put({ ...edition, telegram: { ...edition.telegram, paragraphs: ['ArchiveBeta', 'ArchiveFixture'] } });
  const run = () => preserveAnalysis(repo, fetchPublished, { now, issues: [], published: true });
  assert.deepEqual((await run()).changed, [day]);
  assert.deepEqual((await read()).projectMentions, { PagePay: 2, ArchiveFixture: 1 });
  const before = await readFile(output);
  published.entries.push({ day, name: 'AnotherFixture', aliases: [], sources: [url] });
  assert.deepEqual((await run()).changed, []);
  assert.deepEqual(await readFile(output), before);
  assert.deepEqual(requests, ['https://raw.githubusercontent.com/JackyLHH/nervos-lens/main/data/project-registry.json']);
});

test('a failed, truncated or conflicting published registry never freezes incomplete counts', async t => {
  const { repo, put, run, output } = await fixture(t);
  await run();
  const before = await readFile(output);
  await put({ ...edition, market: null });
  for (const response of [
    new Response(null, { status: 503 }),
    Response.json({ ...registry, seed: registry.seed.slice(1) }),
    Response.json({ ...registry, entries: [...registry.entries, { day, name: 'ArchiveFixture', aliases: ['PagePay'], sources: [url] }] }),
  ]) {
    await assert.rejects(preserveAnalysis(repo, async () => response, { now, issues: [], published: true }), /project registry/);
    assert.deepEqual(await readFile(output), before);
  }
});

test('UTC aggregates use public edition and frozen counts without persisting evidence', async t => {
  const { read, run, calls } = await fixture(t);
  const issues = [{ ...edition, discussionNotes: notes, dailyActivity: activity }];
  assert.deepEqual((await run(issues)).changed, [day]);
  const data = await read();
  assert.equal(data.reportingDate, day);
  assert.deepEqual(data.activity, { x: 8, reddit: 0, topics: 0, replies: 1 });
  assert.deepEqual(data.market, edition.market);
  assert.equal(data.sentiment.sample, 10);
  assert.equal(data.sentiment.netMoodPp, 21);
  assert.deepEqual(data.sentiment.topics, [{ rank: 1, name: 'Fiber payments' }]);
  assert.equal(data.categories['DAOs & Funding'], 1);
  assert.equal(data.categories.Others, 1);
  assert.deepEqual(data.projectMentions, { PagePay: 3 });
  assert.deepEqual(data.forumFollowUps, { total: 1, inBriefings: 1, authorReplies: 1, questions: 0, updates: 1 });
  assert.deepEqual(data.telegram, { messageCount: 6, participantCount: 2, messagesPerUser: 3 });
  assert.equal(data.coverage.telegramPartial, true);
  assert.equal(data.whatToWatch.updated, 1);
  assert.equal(data.developerMomentum, null);
  assert.doesNotMatch(JSON.stringify(data), /privatehandle|PagePay (news|here|there|shipped)|CKAutomata|Unpublished|Weekly only|omit|https:|\/t\/1/);
  assert.deepEqual((await run(issues)).changed, []);
  assert.equal(calls.length, 3);
});

test('archived Reddit figures distinguish a completed search from missing coverage', async t => {
  const { read, run, put, fetcher } = await fixture(t);
  const searched = (searchedDays, items = []) => (url, options) => url.endsWith('/api/reddit')
    ? Response.json({ status: 'active', lastCollectedAt: edition.windowEnd, coverageLimited: true, searchedDays, items })
    : fetcher(url, options);
  await run([], searched(['2026-12-17']));
  assert.equal((await read()).activity.reddit, null);
  await put({ ...edition, market: null });
  await run([], searched([day]));
  const zero = await read();
  assert.equal(zero.activity.reddit, 0);
  assert.equal(zero.coverage.redditPartial, true);
  assert.equal(zero.coverage.redditSnapshot, false);
  await put(edition);
  const thread = { ...post, source: 'reddit', id: 'reddit:1' };
  await run([], searched([day], [thread, thread]));
  assert.equal((await read()).activity.reddit, 1);
});

test('legacy days use public feed time and same-day counts only, revisions replace just analysis.json', async t => {
  const { read, run, put } = await fixture(t);
  await put({ ...edition, telegram: { ...edition.telegram, date: '2026-12-17' }, sentiment: null });
  await run([{ ...edition, generatedAt: '2026-12-19T00:31:00Z', dailyActivity: activity }]);
  const before = await read();
  assert.deepEqual(before.activity, { x: 1, reddit: null, topics: 0, replies: 1 });
  assert.equal(before.telegram, null);
  assert.equal(before.sentiment, null);
  assert.equal(before.whatToWatch, null);
  assert.deepEqual(before.projectMentions, { PagePay: 2 });
  await put({ ...edition, dailyActivity: { ...activity, replies: 0, repliesPartial: true } });
  assert.deepEqual((await run()).changed, [day]);
  const revised = await read();
  assert.notEqual(revised.editionSha256, before.editionSha256);
  assert.equal(revised.activity.replies, null);
  assert.equal(revised.coverage.repliesPartial, true);
  assert.equal(revised.telegram.messageCount, 6);
});

test('a single fetch batch covers 60 completed UTC days and never overwrites older statistics', async t => {
  const { repo, run, calls } = await fixture(t);
  async function insert(date, end) {
    const folder = join(repo, '2026', '10', date);
    await mkdir(folder, { recursive: true });
    const file = join(folder, 'Nervos-Today-' + date + '.json');
    await writeFile(file, JSON.stringify({ ...edition, reportingDate: date, windowStart: date, windowEnd: end,
      generatedAt: end, sentiment: null, telegram: null, topStory: null, highlights: [], dailyActivity: activity }));
    return join(folder, 'analysis.json');
  }
  const first = await insert('2026-10-20', '2026-10-21');
  const earlier = await insert('2026-10-19', '2026-10-20');
  await writeFile(earlier, 'preserved');
  assert.deepEqual((await run()).changed, ['2026-10-20', day]);
  const row = JSON.parse(await readFile(first));
  assert.equal(row.activity.x, 8);
  assert.equal(row.activity.replies, 1);
  assert.equal(row.forumFollowUps, null);
  assert.ok(row.coverage.forumFollowUpsPartial);
  assert.ok(row.coverage.projectMentionsPartial);
  assert.deepEqual(row.projectMentions, {});
  assert.equal(await readFile(earlier, 'utf8'), 'preserved');
  assert.equal(calls.length, 3);
});

test('a bad feed or timeout does not overwrite a prior snapshot and the next run can retry', async t => {
  const { output, run, put } = await fixture(t);
  await run();
  const before = await readFile(output);
  await put({ ...edition, market: null });
  for (const failed of [() => new Response('unavailable', { status: 503 }), () => Response.json({ preview: true, items: [] }),
    () => Response.json({ status: 'degraded', items: [] }),
    () => { throw new DOMException('private response', 'TimeoutError'); }]) {
    await assert.rejects(run([], failed), /Retry preserve-analysis/);
    assert.deepEqual(await readFile(output), before);
  }
  assert.deepEqual((await run()).changed, [day]);
});

test('historical items are untouched and an unsafe path or mislabeled date is rejected before network access', async t => {
  const { repo, calls, put, run, output } = await fixture(t);
  const old = join(repo, '2025', '01', '2025-01-01');
  await mkdir(old, { recursive: true });
  await writeFile(join(old, 'Nervos-Today-2025-01-01.json'), 'not parsed');
  await writeFile(join(old, 'analysis.json'), 'preserved');
  await put({ ...edition, reportingDate: '2026-12-17' });
  await assert.rejects(run(), /Invalid public edition/);
  await put(edition);
  await symlink(join(old, 'analysis.json'), output);
  await assert.rejects(run(), /Unsafe archive file/);
  assert.equal(await readFile(join(old, 'analysis.json'), 'utf8'), 'preserved');
  assert.deepEqual(calls, []);
});
