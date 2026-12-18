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
});

test('the CLI binds the first citation to the requested lead only in private evidence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'discussion-lead-'));
  const file = (name, data) => {
    const path = join(dir, name + '.json');
    writeFileSync(path, JSON.stringify(data));
    return path;
  };
  const run = (script, ...args) => spawnSync(process.execPath, [join(import.meta.dirname, script + '.mjs'), ...args],
    { encoding: 'utf8' });
  try {
    const result = run('prepare-discussion-summary', '--date', date, '--lead-url', leadUrl,
      '--x-receipts', file('receipts', xReceipts), '--x-snapshot', file('x', snapshots[0]),
      '--forum-snapshot', file('talk', snapshots[1]), '--reddit-snapshot', file('reddit', snapshots[2]));
    assert.equal(result.status, 0, result.stderr);
    const evidence = JSON.parse(result.stdout);
    assert.equal(evidence.leadUrl, leadUrl);
    const highlight = { category: 'DAOs & Funding', detail: 'A grant debate.', urls: [leadUrl] };
    const incomplete = {
      windowStart: stamp(-day), windowEnd: stamp(0), generatedAt: stamp(0), sources: ['x', 'nervos-talk'],
      highlights: [highlight], featuredDiscussions: [], cover: { headline: 'Funding debate', alt: 'Two proposals.' },
    };
    const base = file('base', { issues: [] });
    const validate = (action, candidate) => run('validate-discussion-summary', action, base,
      file('candidate', candidate), file('evidence', evidence));
    assert.match(validate('--append', incomplete).stderr, /Provide Community Sentiment/);
    assert.match(validate('--compare-base', { issues: [incomplete] }).stderr, /Provide Community Sentiment/);
    const reportingDay = incomplete.windowStart.slice(0, 10);
    const sentiment = aggregateSentiment({ end: reportingDay, items: [
      { source: 'nervos-talk', id: '1', day: reportingDay, topics: ['Funding'], sentiment: null, sentimentTarget: 'ecosystem' },
    ] });
    const issue = { ...incomplete, sentiment };
    const appended = validate('--append', issue);
    assert.equal(appended.status, 0, appended.stderr);
    assert.deepEqual(JSON.parse(appended.stdout), { issues: [issue] });
    const other = { ...highlight, urls: [topics[1].url] };
    for (const highlights of [[other, highlight], [{ ...highlight, urls: [topics[1].url, leadUrl] }]]) {
      const invalid = { ...issue, highlights };
      assert.match(validate('--append', invalid).stderr, /first highlight must cite/);
      assert.match(validate('--compare-base', { issues: [invalid] }).stderr, /first highlight must cite/);
    }
    evidence.sources[1].evidence.find(item => item.url === leadUrl).publishedAt = stamp(0);
    assert.match(validate('--append', issue).stderr, /verified evidence inside/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
