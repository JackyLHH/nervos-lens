import { createReadStream } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const origin = 'https://nervos-lens.vercel.app';
const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const toleranceMs = 60_000;
const retentionMs = 30 * dayMs;
const maxReceiptBytes = 16 * 1024;
const maxReceiptRows = 32;
const maxResponseBytes = 4 * 1024 * 1024;
const maxXPosts = 2000;
const maxTalkTopics = 1000;
const requestTimeoutMs = 18_000;
const engagementCandidatesPerGroup = 16;
const recentCandidatesPerGroup = 8;

class InputNotReady extends Error {}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

function iso(time) {
  return new Date(time).toISOString();
}

function dateStart(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const start = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(start) && iso(start).slice(0, 10) === day ? start : NaN;
}

function parseTimestamp(value) {
  // The production APIs and the D1 receipt use canonical UTC ISO timestamps.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && iso(time) === value ? time : NaN;
}

function summaryWindow(date, now) {
  // Beijing 08:00 is midnight UTC on the same calendar date.
  const end = dateStart(date);
  if (!Number.isFinite(end)) throw new Error('--date must be a valid Beijing date in YYYY-MM-DD format.');
  const start = end - dayMs;
  if (end > now) throw new InputNotReady('The Beijing 08:00 cutoff has not passed.');
  if (start < now - retentionMs) throw new InputNotReady('The full window is no longer covered by the sources’ 30-day retention.');
  return { date, start, end, split: start + 12 * hourMs };
}

function integer(value, maximum = Number.MAX_SAFE_INTEGER) {
  return Number.isSafeInteger(value) && value >= 0 && value <= maximum;
}

async function boundedJson(stream, bytesLimit) {
  if (!stream) throw new Error('The JSON response has no body.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let content = '';
  for await (const chunk of stream) {
    length += chunk.byteLength;
    if (length > bytesLimit) throw new Error('The JSON input exceeded its size limit.');
    content += decoder.decode(chunk, { stream: true });
  }
  return JSON.parse(content + decoder.decode());
}

async function fetchSnapshot(fetcher, path, label) {
  try {
    const response = await fetcher(new URL(path, origin), {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(requestTimeoutMs),
    });
    if (!response.ok || Number(response.headers.get('Content-Length')) > maxResponseBytes
      || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('The production endpoint did not return an acceptable JSON response.');
    }
    return await boundedJson(response.body, maxResponseBytes);
  } catch {
    throw new InputNotReady(`${label} production snapshot is unavailable or invalid.`);
  }
}

function readReceipts(payload, window, now) {
  if (!Array.isArray(payload) || payload.length > maxReceiptRows) {
    throw new Error('Provide a JSON array of projected grok_x_reviews receipt rows.');
  }
  const expected = [
    { day: iso(window.start).slice(0, 10), slot: 'evening', end: window.split },
    { day: window.date, slot: 'morning', end: window.end },
  ];
  return expected.map(({ day, slot, end }) => {
    const matching = [];
    for (const value of payload) {
      const row = object(value);
      if (row?.day !== day || row.published_slot !== slot || row.reviewer_id !== 'automatic:grok') continue;
      const reviewedAt = parseTimestamp(row.reviewed_at);
      if (!Number.isFinite(reviewedAt) || reviewedAt < end || reviewedAt > now + toleranceMs
        || !integer(row.received_count, maxXPosts) || row.approved_count !== row.received_count) {
        throw new InputNotReady(`Invalid X publication receipt for ${day} ${slot}.`);
      }
      matching.push({ day, slot, decisionAt: row.reviewed_at, publishedCount: row.approved_count });
    }
    matching.sort((a, b) => b.decisionAt.localeCompare(a.decisionAt) || b.publishedCount - a.publishedCount);
    if (!matching.length) throw new InputNotReady(`X publication is unconfirmed for ${day} ${slot}.`);
    return matching[0];
  });
}

function readTopic(value, source, now) {
  const data = object(value);
  const x = source === 'x';
  const match = typeof data?.url !== 'string' ? null : (x
    ? /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/([1-9]\d{0,19})$/.exec(data.url)
    : /^https:\/\/talk\.nervos\.org\/t\/([1-9]\d{0,15})$/.exec(data.url));
  const published = parseTimestamp(data?.publishedAt);
  const updated = parseTimestamp(data?.updatedAt);
  const title = typeof data?.title === 'string' ? data.title.trim() : '';
  if (!match || data.source !== source || data.id !== `${source}:${match[1]}` || !title
    || title.length > (x ? 500 : 350) || !Number.isFinite(published) || !Number.isFinite(updated)
    || updated < published || updated > now + toleranceMs) {
    throw new InputNotReady(`Invalid record in the ${source} production snapshot.`);
  }

  const engagement = {};
  for (const field of x ? ['replyCount', 'repostCount', 'likeCount', 'viewCount'] : ['replyCount', 'likeCount', 'viewCount']) {
    const count = data[field];
    if (count == null) continue;
    if (!integer(count)) throw new InputNotReady(`Invalid engagement count in the ${source} production snapshot.`);
    engagement[field] = count;
  }
  return { id: data.id, source, url: data.url, title, publishedAt: data.publishedAt,
    published, updated, engagement };
}

function readTopics(snapshot, source, max, now) {
  if (!Array.isArray(snapshot?.items) || snapshot.items.length > max || !Array.isArray(snapshot.sources)
    || snapshot.sources.length !== 1 || snapshot.sources[0]?.id !== source || snapshot.sources[0]?.status !== 'active') {
    throw new InputNotReady(`${source} production snapshot is not active.`);
  }
  const items = snapshot.items.map((row) => readTopic(row, source, now));
  if (new Set(items.map(({ id }) => id)).size !== items.length) {
    throw new InputNotReady(`Duplicate records in the ${source} production snapshot.`);
  }
  return items;
}

function chooseEvidence(items, kind) {
  const activity = (item) => kind === 'thread-activity' ? item.updated : item.published;
  const newestFirst = (a, b) => activity(b) - activity(a) || a.id.localeCompare(b.id, 'en');
  const engaged = [...items].sort((a, b) => (b.engagement.replyCount ?? -1) - (a.engagement.replyCount ?? -1)
    || (b.engagement.repostCount ?? -1) - (a.engagement.repostCount ?? -1)
    || (b.engagement.likeCount ?? -1) - (a.engagement.likeCount ?? -1)
    || newestFirst(a, b)).slice(0, engagementCandidatesPerGroup);
  const included = new Set(engaged.map(({ id }) => id));
  const recent = items.filter(({ id }) => !included.has(id)).sort(newestFirst).slice(0, recentCandidatesPerGroup);
  return [...engaged, ...recent].map(({ id, source, url, title, publishedAt, updated, engagement }) => ({
    id, source, kind, url, title, publishedAt,
    ...(kind === 'thread-activity' ? { latestActivityAt: iso(updated) } : {}),
    engagement,
  }));
}

function collectX(snapshot, receipts, window, now) {
  const items = readTopics(snapshot, 'x', maxXPosts, now);
  const collected = parseTimestamp(snapshot.lastCollectedAt);
  const asOf = parseTimestamp(snapshot.asOf);
  if (snapshot.status !== 'active' || !Number.isFinite(collected) || collected > now + toleranceMs
    || snapshot.sources[0].lastSuccessAt !== snapshot.asOf
    || (items.length > 0 ? !Number.isFinite(asOf) || asOf > now + toleranceMs : snapshot.asOf !== null)
    || receipts.some(({ decisionAt }) => collected < parseTimestamp(decisionAt))) {
    throw new InputNotReady('The X production snapshot has not caught up with both verified publication receipts.');
  }

  const oldest = items.reduce((minimum, item) => Math.min(minimum, item.published), Infinity);
  if (typeof snapshot.hasMore !== 'boolean' || (snapshot.hasMore && oldest >= window.start)) {
    throw new InputNotReady('The public X snapshot does not cover the full briefing window.');
  }
  const evening = items.filter(({ published }) => published >= window.start && published < window.split);
  const morning = items.filter(({ published }) => published >= window.split && published < window.end);
  if (evening.length < receipts[0].publishedCount || morning.length < receipts[1].publishedCount) {
    throw new InputNotReady('The public X snapshot has fewer posts in a slot than its verified publication receipt.');
  }
  const hasSummary = ({ title }) => title !== 'English summary unavailable';
  const evidence = [...chooseEvidence(evening.filter(hasSummary), 'new-post'),
    ...chooseEvidence(morning.filter(hasSummary), 'new-post')];
  return {
    source: 'x',
    lastCollectedAt: snapshot.lastCollectedAt,
    verifiedSlots: receipts,
    publishedInWindow: evening.length + morning.length,
    evidenceCount: evidence.length,
    scope: 'Website publication is confirmed for two scheduled Grok batches. Search coverage is limited to what Grok found. Each title is an English summary collected by Grok. Engagement is cumulative at observation time.',
    evidence,
  };
}

function collectTalk(snapshot, window, now) {
  const items = readTopics(snapshot, 'nervos-talk', maxTalkTopics, now);
  const providerObservation = parseTimestamp(snapshot.asOf);
  const collected = parseTimestamp(snapshot.collection?.lastCollectedAt);
  if (snapshot.collection?.complete !== true || snapshot.sources[0].lastSuccessAt !== snapshot.asOf
    || !Number.isFinite(providerObservation) || !Number.isFinite(collected)
    || providerObservation < window.end || collected < providerObservation || collected > now + toleranceMs) {
    throw new InputNotReady('Nervos Talk has no complete, source-dated collection after the Beijing 08:00 cutoff.');
  }
  const newTopics = items.filter(({ published }) => published >= window.start && published < window.end);
  const activeThreads = items.filter(({ published, updated }) => published < window.start
    && updated >= window.start && updated < window.end);
  const evidence = [...chooseEvidence(newTopics, 'new-topic'), ...chooseEvidence(activeThreads, 'thread-activity')];
  return {
    source: 'nervos-talk',
    lastCollectedAt: snapshot.collection.lastCollectedAt,
    sourceObservedAt: snapshot.asOf,
    publishedInWindow: newTopics.length,
    earlierThreadsWithLatestActivityInWindow: activeThreads.length,
    evidenceCount: evidence.length,
    scope: 'Public topic metadata only. Activity counts older tracked topics whose latest visible activity falls inside the window. Reply text and individual reply timestamps are unavailable, and topics created more than 30 days before the snapshot are excluded. Engagement is cumulative at observation time.',
    evidence,
  };
}

export async function prepareDiscussionSummary({ date, xReceipts, snapshots, now = Date.now(), fetcher = fetch } = {}) {
  const requestedDate = date ?? iso(now + 8 * hourMs).slice(0, 10);
  const window = summaryWindow(requestedDate, now);
  const receipts = readReceipts(xReceipts, window, now);
  const [x, talk] = snapshots ?? await Promise.all([
    fetchSnapshot(fetcher, '/api/grok-x/published', 'X'),
    fetchSnapshot(fetcher, '/api/nervos-talk?scope=combined', 'Nervos Talk'),
  ]);
  return {
    date: requestedDate,
    window: { timeZone: 'Asia/Shanghai', startInclusive: iso(window.start), endExclusive: iso(window.end) },
    sources: [collectX(x, receipts, window, now), collectTalk(talk, window, now)],
  };
}

async function main() {
  const { values } = parseArgs({ options: {
    date: { type: 'string' },
    'x-receipts': { type: 'string' },
    'x-snapshot': { type: 'string' },
    'forum-snapshot': { type: 'string' },
    help: { type: 'boolean' },
  } });
  if (values.help) {
    process.stdout.write('Usage: node scripts/prepare-discussion-summary.mjs --x-receipts <path> [--date YYYY-MM-DD]\n'
      + 'For connector-fetched snapshots, also supply --x-snapshot <path> --forum-snapshot <path>.\n'
      + 'Receipts must be a JSON array of rows projected from the authorized Sites grok_x_reviews table.\n'
      + 'Fields: day, published_slot, reviewer_id, reviewed_at, received_count, approved_count.\n');
    return;
  }
  const path = values['x-receipts'];
  if (!path) throw new InputNotReady('X publication receipts are required. Supply the verified rows with --x-receipts.');
  let xReceipts;
  try {
    xReceipts = await boundedJson(createReadStream(path), maxReceiptBytes);
  } catch {
    throw new Error('Could not read the X receipt file as bounded UTF-8 JSON.');
  }
  const snapshotPaths = [values['x-snapshot'], values['forum-snapshot']];
  const supplied = snapshotPaths.filter(Boolean);
  if (supplied.length === 1) throw new Error('Supply both snapshot files together.');
  const snapshots = supplied.length ? await Promise.all(supplied.map((file) => boundedJson(createReadStream(file), maxResponseBytes))) : undefined;
  const input = await prepareDiscussionSummary({ date: values.date, xReceipts, snapshots });
  process.stdout.write(`${JSON.stringify(input, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof InputNotReady ? 'Inputs not ready' : 'Invalid input'}: ${error.message}\n`);
    process.exitCode = 1;
  });
}
