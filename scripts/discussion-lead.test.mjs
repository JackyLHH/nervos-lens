import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { aggregateSentiment } from './community-sentiment.mjs';
import { prepareDiscussionSummary } from './prepare-discussion-summary.mjs';

const day = 86_400_000;
const end = Math.floor(Date.now() / day) * day;
const stamp = offset => new Date(end + offset).toISOString();
const date = stamp(0).slice(0, 10);
const topic = (id, offset) => ({
  id: 'nervos-talk:' + id, source: 'nervos-talk', url: 'https://talk.nervos.org/t/' + id,
  title: 'Topic ' + id, publishedAt: stamp(offset), updatedAt: stamp(offset), replyCount: id,
});
const topics = Array.from({ length: 25 }, (_, i) => topic(i + 1, -day + i * 1000));
const leadUrl = topics[0].url;
const xReceipts = ['evening', 'morning'].map((slot, i) => ({
  day: stamp((i - 1) * day).slice(0, 10), published_slot: slot,
  reviewer_id: 'automatic:grok', reviewed_at: stamp(0), received_count: 0, approved_count: 0,
}));
const source = (id, lastSuccessAt) => ({ id, lastSuccessAt, status: 'active' });
const snapshots = [
  { sources: [source('x', null)], items: [], status: 'active', lastCollectedAt: stamp(0), asOf: null, hasMore: false },
  { sources: [source('nervos-talk', stamp(0))], items: topics, asOf: stamp(0),
    collection: { complete: true, lastCollectedAt: stamp(0) } },
  { status: 'paused', preview: false, items: [], lastCollectedAt: stamp(0) },
];
const input = { date, xReceipts, snapshots, now: end };

test('only an explicit lead expands the normal 24-topic sample, without duplicates', async () => {
  const ordinary = await prepareDiscussionSummary(input);
  assert.ok(!Object.hasOwn(ordinary, 'leadUrl'));
  const sample = ordinary.sources[1].evidence;
  assert.equal(sample.length, 24);
  assert.ok(!sample.some(item => item.url === leadUrl));
  const pinned = await prepareDiscussionSummary({ ...input, leadUrl });
  assert.equal(pinned.leadUrl, leadUrl);
  assert.equal(pinned.sources[1].evidenceCount, 25);
  assert.deepEqual(pinned.sources[1].evidence.slice(0, 24), sample);
  assert.equal(pinned.sources[1].evidence.at(-1).url, leadUrl);
  const alreadyIncluded = await prepareDiscussionSummary({ ...input, leadUrl: sample[0].url });
  assert.deepEqual(alreadyIncluded.sources, ordinary.sources);
});

test('a lead must be canonical and eligible for the specific reporting window', async () => {
  await assert.rejects(prepareDiscussionSummary({ ...input, leadUrl: leadUrl + '?tracking=1' }), /canonical/);
  await assert.rejects(prepareDiscussionSummary({ ...input, leadUrl: topic(99, -1).url }), /absent or ineligible/);
  const withTopic = item => prepareDiscussionSummary({
    ...input, leadUrl, snapshots: [snapshots[0], { ...snapshots[1], items: [item] }, snapshots[2]],
  });
  await assert.rejects(withTopic(topic(1, 0)), /absent or ineligible/);
  await assert.rejects(withTopic(topic(1, -day - 1)), /absent or ineligible/);
  const active = await withTopic({ ...topic(1, -day - 1), updatedAt: stamp(-1) });
  assert.equal(active.sources[1].evidence[0].kind, 'thread-activity');
  assert.equal(active.sources[1].replyCoverage, 'partial');
  assert.equal(active.sources[1].repliesInWindow, 0);
});

function talkPost(topicId, postNumber, offset, author = 'member') {
  return {
    id: postNumber === 1 ? 'nervos-talk:' + topicId : 'nervos-talk:post:' + (topicId * 100 + postNumber),
    source: 'nervos-talk', topicId, postNumber, author, isTopicAuthor: postNumber === 1 ? true : null,
    publishedAt: stamp(offset), url: topic(topicId, offset).url + (postNumber === 1 ? '' : '/' + postNumber),
    context: 'Topic ' + topicId, text: 'Private input for post ' + postNumber, engagement: 0,
  };
}

function talkFixture(t, posts, complete = true) {
  const dir = mkdtempSync(join(tmpdir(), 'discussion-posts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'posts.json');
  writeFileSync(file, JSON.stringify({ version: 1, collectedAt: stamp(0), from: stamp(-day), complete, posts }), { mode: 0o600 });
  return file;
}

test('reply evidence survives newer activity, old parent expiry and the topic sample limit', async t => {
  const items = [topic(1, -day), { ...topic(2, -7 * day), author: 'Builder', updatedAt: stamp(0) }];
  const first = talkPost(1, 1, -day);
  const update = talkPost(2, 7, -day, 'builder');
  const question = talkPost(2, 8, -1);
  const old = Array.from({ length: 25 }, (_, i) => talkPost(3, i + 2, -500 + i));
  const talkPostsPath = talkFixture(t, [first, update, question, ...old]);
  const args = { ...input, talkPostsPath, snapshots: [snapshots[0], { ...snapshots[1], items }, snapshots[2]] };
  const result = await prepareDiscussionSummary({ ...args, leadUrl: update.url });
  const talk = result.sources[1];
  assert.equal(result.leadUrl, update.url);
  assert.equal(talk.publishedInWindow, 1);
  assert.equal(talk.repliesInWindow, 27);
  assert.equal(talk.replyCoverage, 'complete');
  assert.equal(talk.evidenceCount, 28);
  assert.equal(talk.evidence.filter(row => row.kind === 'thread-activity').length, 0);
  const byId = new Map(talk.evidence.map(row => [row.id, row]));
  assert.equal(byId.get(first.id).text, first.text);
  assert.equal(byId.get(update.id).isTopicAuthor, true);
  assert.equal(byId.get(question.id).isTopicAuthor, false);
  assert.equal(byId.get(old[0].id).isTopicAuthor, null);
  assert.equal(byId.get(old[0].id).title, old[0].context);
  const pinned = await prepareDiscussionSummary({ ...args, leadUrl: items[1].url });
  assert.equal(pinned.sources[1].evidence.find(row => row.url === items[1].url).latestActivityAt, stamp(-1));
  await assert.rejects(prepareDiscussionSummary({ ...args, leadUrl: items[1].url + '/9' }), /absent or ineligible/);
});

test('partial coverage retains replies and uses metadata only for other threads', async t => {
  const items = [1, 2].map(id => ({ ...topic(id, -3 * day), updatedAt: stamp(-1) }));
  const talkPostsPath = talkFixture(t, [talkPost(1, 2, -1)], false);
  const result = await prepareDiscussionSummary({ ...input, talkPostsPath,
    snapshots: [snapshots[0], { ...snapshots[1], items }, snapshots[2]] });
  const talk = result.sources[1];
  assert.equal(talk.replyCoverage, 'partial');
  assert.deepEqual(talk.evidence.map(row => [row.kind, row.url]),
    [['reply', items[0].url + '/2'], ['thread-activity', items[1].url]]);
});

test('the CLI binds the first citation to the requested lead only in private evidence', t => {
  const dir = mkdtempSync(join(tmpdir(), 'discussion-lead-'));
  const file = (name, data) => {
    const path = join(dir, name + '.json');
    writeFileSync(path, JSON.stringify(data));
    return path;
  };
  const run = (script, ...args) => spawnSync(process.execPath, [join(import.meta.dirname, script + '.mjs'), ...args],
    { encoding: 'utf8' });
  try {
    const prepare = (lead, ...extra) => run('prepare-discussion-summary', '--date', date, '--lead-url', lead,
      '--x-receipts', file('receipts', xReceipts), '--x-snapshot', file('x', snapshots[0]),
      '--forum-snapshot', file('talk', snapshots[1]), '--reddit-snapshot', file('reddit', snapshots[2]), ...extra);
    const result = prepare(leadUrl);
    assert.equal(result.status, 0, result.stderr);
    const evidence = JSON.parse(result.stdout);
    assert.equal(evidence.leadUrl, leadUrl);
    const highlight = { category: 'DAOs & Funding', detail: 'A grant debate.', urls: [leadUrl] };
    const incomplete = {
      windowStart: stamp(-day), windowEnd: stamp(0), generatedAt: stamp(0), sources: ['x', 'nervos-talk'],
      highlights: [highlight], featuredDiscussions: [], cover: { headline: 'Funding debate', alt: 'Two proposals.' },
    };
    const base = file('base', { issues: [] });
    const validate = (action, candidate, inputEvidence = evidence) => run('validate-discussion-summary', action, base,
      file('candidate', candidate), file('evidence', inputEvidence));
    assert.match(validate('--append', incomplete).stderr, /Provide Community Sentiment/);
    assert.match(validate('--compare-base', { issues: [incomplete] }).stderr, /Provide Community Sentiment/);
    const reportingDay = incomplete.windowStart.slice(0, 10);
    const sentiment = aggregateSentiment({ end: reportingDay, items: [
      { source: 'nervos-talk', id: '1', day: reportingDay, topics: ['Funding'], sentiment: null, sentimentTarget: 'ecosystem' },
    ] });
    const issue = { ...incomplete, sentiment, developerActivity: { asOf: stamp(0), day: { projects: [], people: [] }, news: [] } };
    const appended = validate('--append', issue);
    assert.equal(appended.status, 0, appended.stderr);
    const dailyActivity = { x: 0, topics: 25, replies: 0, repliesPartial: true,
      reddit: null, redditPartial: false, redditEstimated: false };
    assert.deepEqual(JSON.parse(appended.stdout), { issues: [{ ...issue, dailyActivity }] });
    assert.equal(validate('--compare-base', JSON.parse(appended.stdout)).status, 0);
    assert.match(validate('--append', { ...issue, dailyActivity: { ...dailyActivity, x: 1 } }).stderr, /full verified input/);
    assert.match(validate('--append', { ...issue, dailyActivity: { ...dailyActivity, text: 'private' } }).stderr, /Invalid public daily/);
    const other = { ...highlight, urls: [topics[1].url] };
    for (const highlights of [[other, highlight], [{ ...highlight, urls: [topics[1].url, leadUrl] }]]) {
      const invalid = { ...issue, highlights };
      assert.match(validate('--append', invalid).stderr, /first highlight must cite/);
      assert.match(validate('--compare-base', { issues: [invalid] }).stderr, /first highlight must cite/);
    }
    evidence.sources[1].evidence.find(item => item.url === leadUrl).publishedAt = stamp(0);
    assert.match(validate('--append', issue).stderr, /verified evidence inside/);
    const reply = talkPost(77, 6, -1);
    const withReply = prepare(reply.url, '--talk-posts', talkFixture(t, [reply]));
    assert.equal(withReply.status, 0, withReply.stderr);
    const replyEvidence = JSON.parse(withReply.stdout);
    const updatedIssue = { ...issue, highlights: [{ ...highlight, urls: [reply.url] }] };
    const published = validate('--append', updatedIssue, replyEvidence);
    assert.equal(published.status, 0, published.stderr);
    assert.deepEqual(JSON.parse(published.stdout), { issues: [{ ...updatedIssue,
      dailyActivity: { ...dailyActivity, replies: 1, repliesPartial: false } }] });
    const row = replyEvidence.sources[1].evidence.find(item => item.kind === 'reply');
    row.publishedAt = stamp(0);
    assert.match(validate('--append', updatedIssue, replyEvidence).stderr, /own permalink and creation time/);
    row.publishedAt = stamp(-1);
    row.postNumber++;
    assert.match(validate('--append', updatedIssue, replyEvidence).stderr, /own permalink and creation time/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the same reviewed Reddit snapshot supplies briefing and topic evidence without inventing mood', async () => {
  const { prepareSentiment } = await import('./prepare-sentiment.mjs');
  const publishedAt = stamp(-day);
  const item = { id:'reddit:abc', title:'Nervos Network update', source:'reddit', subreddit:'NervosNetwork',
    url:'https://www.reddit.com/r/NervosNetwork/comments/abc/', publishedAt, updatedAt:publishedAt,
    publishedAtEstimated:false, publishedAtPrecision:'day', replyCount:null, score:2 };
  const reddit = { ...snapshots[2], status:'active', collectionStarted:true, coverageLimited:true, items:[item] };
  const news = await prepareDiscussionSummary({ ...input, snapshots:[snapshots[0],snapshots[1],reddit] });
  assert.equal(news.reddit.status,'partial');
  assert.equal(news.sources.at(-1).publishedInWindow,1);
  assert.equal(news.sources.at(-1).evidence[0].url,item.url);
  const data = await prepareSentiment({ end:publishedAt.slice(0,10), now:end, snapshots:{
    x:snapshots[0], 'nervos-talk':{ ...snapshots[1],items:[] }, reddit,
  }, fetcher:async () => { throw new Error("Offline"); } });
  assert.ok(data.gaps.includes('reddit:limited-search'));
  assert.ok(data.gaps.includes('reddit:headline-only'));
  assert.deepEqual(data.items.map(row => row.id),[item.id]);
  const empty = await prepareDiscussionSummary({ ...input, snapshots:[snapshots[0],snapshots[1],{...reddit,items:[]}] });
  assert.equal(empty.reddit.status,'unavailable');
});
