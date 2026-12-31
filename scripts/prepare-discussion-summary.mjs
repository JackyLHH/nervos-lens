import { createReadStream } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { redditDiscussionUrl } from '../lib/discussion-summary-sources.ts';
import { discussionRetentionDays } from '../lib/discussion-window.ts';
import { siteOrigin } from '../lib/site-origins.ts';
import { isTalkTopicAuthor, resolveTalkPosts } from './talk-posts.mjs';

const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
const toleranceMs = 60_000;
const retentionMs = discussionRetentionDays * dayMs;
const maxReceiptBytes = 16 * 1024;
const maxReceiptRows = 32;
const maxResponseBytes = 4 * 1024 * 1024;
const maxXPosts = 6000;
const maxXBatch = 2000;
const maxTalkTopics = 3400;
const maxRedditPosts = 5000;
const requestTimeoutMs = 18_000;
const engagementCandidatesPerGroup = 16;
const recentCandidatesPerGroup = 8;
const topicUrls = {
  x: /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/(?<id>[1-9]\d{0,19})$/,
  'nervos-talk': /^https:\/\/talk\.nervos\.org\/t\/(?<id>[1-9]\d{0,15})$/,
  reddit: redditDiscussionUrl,
};
const replyUrl = /^https:\/\/talk\.nervos\.org\/t\/[1-9]\d{0,15}\/(?:[2-9]|[1-9]\d{1,15})$/;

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
  const end = dateStart(date);
  if (!Number.isFinite(end)) throw new Error('--date must be the UTC end date in YYYY-MM-DD format.');
  const start = end - dayMs;
  if (end > now) throw new InputNotReady('The midnight UTC cutoff has not passed.');
  if (start < now - retentionMs) throw new InputNotReady(`The full window is no longer covered by the sources’ ${discussionRetentionDays}-day retention.`);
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
    const response = await fetcher(new URL(path, siteOrigin), {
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
        || !integer(row.received_count, maxXBatch) || row.approved_count !== row.received_count) {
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
  const reddit = source === 'reddit';
  const link = typeof data?.url === 'string' ? topicUrls[source].exec(data.url)?.groups : null;
  const published = parseTimestamp(data?.publishedAt);
  const updated = parseTimestamp(data?.updatedAt);
  const title = typeof data?.title === 'string' ? data.title.trim() : '';
  if (!link || data.source !== source || data.id !== `${source}:${link.id}` || !title
    || title.length > (x ? 500 : 350) || !Number.isFinite(published) || !Number.isFinite(updated)
    || updated < published || updated > now + toleranceMs) {
    throw new InputNotReady(`Invalid record in the ${source} production snapshot.`);
  }

  const engagement = {};
  const fields = x ? ['replyCount', 'repostCount', 'likeCount', 'viewCount']
    : reddit ? ['replyCount', 'score'] : ['replyCount', 'likeCount', 'viewCount'];
  for (const field of fields) {
    const count = data[field];
    if (count == null) continue;
    if (field === 'score' ? !Number.isSafeInteger(count) : !integer(count)) {
      throw new InputNotReady(`Invalid engagement count in the ${source} production snapshot.`);
    }
    engagement[field] = count;
  }
  const topic = { id: data.id, source, url: data.url, title, publishedAt: data.publishedAt, published, updated, engagement };
  if (!reddit) return topic;
  const { subreddit, publishedAtPrecision, publishedAtEstimated } = data;
  if (subreddit !== link.subreddit || updated !== published || typeof publishedAtEstimated !== 'boolean'
    || !['time', 'day'].includes(publishedAtPrecision)
    || (publishedAtPrecision === 'time' ? publishedAtEstimated : published % dayMs !== 0)) {
    throw new InputNotReady('Invalid Reddit post date or subreddit in the production snapshot.');
  }
  return { ...topic, subreddit, publishedAtPrecision, publishedAtEstimated };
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

function chooseEvidence(items, kind, leadUrl) {
  const activity = (item) => kind === 'thread-activity' ? item.updated : item.published;
  const newestFirst = (a, b) => activity(b) - activity(a) || a.id.localeCompare(b.id, 'en');
  const engaged = [...items].sort((a, b) => (b.engagement.replyCount ?? -1) - (a.engagement.replyCount ?? -1)
    || (b.engagement.score ?? Number.MIN_SAFE_INTEGER) - (a.engagement.score ?? Number.MIN_SAFE_INTEGER)
    || (b.engagement.repostCount ?? -1) - (a.engagement.repostCount ?? -1)
    || (b.engagement.likeCount ?? -1) - (a.engagement.likeCount ?? -1)
    || newestFirst(a, b)).slice(0, engagementCandidatesPerGroup);
  const included = new Set(engaged.map(({ id }) => id));
  const recent = items.filter(({ id }) => !included.has(id)).sort(newestFirst).slice(0, recentCandidatesPerGroup);
  // A requested lead can expand the sample, but only from this eligible group.
  const selected = [...engaged, ...recent];
  if (leadUrl && !selected.some(item => item.url === leadUrl)) {
    const lead = items.find(item => item.url === leadUrl);
    if (lead) selected.push(lead);
  }
  return selected.map(({ id, source, url, title, publishedAt, updated, engagement,
    subreddit, publishedAtPrecision, publishedAtEstimated }) => ({
    id, source, kind, url, title, publishedAt,
    ...(kind === 'thread-activity' ? { latestActivityAt: iso(updated) } : {}),
    ...(source === 'reddit' ? { subreddit, publishedAtPrecision, publishedAtEstimated } : {}),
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
  const evidence = [...chooseEvidence(evening.filter(hasSummary), 'new-post', window.leadUrl),
    ...chooseEvidence(morning.filter(hasSummary), 'new-post', window.leadUrl)];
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

function collectTalk(snapshot, window, now, stream) {
  const items = readTopics(snapshot, 'nervos-talk', maxTalkTopics, now);
  const providerObservation = parseTimestamp(snapshot.asOf);
  const collected = parseTimestamp(snapshot.collection?.lastCollectedAt);
  if (snapshot.collection?.complete !== true || snapshot.sources[0].lastSuccessAt !== snapshot.asOf
    || !Number.isFinite(providerObservation) || !Number.isFinite(collected)
    || providerObservation < window.end || collected < providerObservation || collected > now + toleranceMs) {
    throw new InputNotReady('Nervos Talk has no complete, source-dated collection after the midnight UTC cutoff.');
  }
  const newTopics = items.filter(({ published }) => published >= window.start && published < window.end);
  const activeThreads = items.filter(({ published, updated }) => published < window.start
    && updated >= window.start && updated < window.end);
  const parents = new Map(snapshot.items.map(topic => [topic.id, topic]));
  const firstPosts = new Map();
  const replies = [];
  const latestReply = new Map();
  // The post stream has already been filtered by each post's own creation time.
  // Joining on a retained topic or on its last activity would drop old threads
  // and replies followed by another post just after the UTC cutoff.
  for (const post of stream.posts) {
    if (post.postNumber === 1) {
      firstPosts.set(post.id, post);
      continue;
    }
    const { id, source, topicId, postNumber, url, author, text, engagement } = post;
    const key = 'nervos-talk:' + topicId;
    const parent = parents.get(key);
    const created = Date.parse(post.publishedAt);
    const isTopicAuthor = isTalkTopicAuthor(post, parent?.author);
    replies.push({ id, source, kind: 'reply', topicId, postNumber, url, title: post.context || parent?.title || '',
      publishedAt: iso(created), author, isTopicAuthor, text, engagement });
    latestReply.set(key, Math.max(latestReply.get(key) ?? 0, created));
  }
  const topics = chooseEvidence(newTopics, 'new-topic', window.leadUrl).map(item => {
    const first = firstPosts.get(item.id);
    return first ? { ...item, author: first.author, text: first.text } : item;
  });
  // Metadata alone is a fallback, never a second copy of an observed reply.
  // Keep an explicitly requested parent citation tied to the verified reply time.
  const fallback = stream.complete ? [] : activeThreads.filter(item => !latestReply.has(item.id));
  const requestedParent = items.find(item => item.url === window.leadUrl && item.published < window.start);
  if (requestedParent && latestReply.has(requestedParent.id)) {
    fallback.push({ ...requestedParent, updated: latestReply.get(requestedParent.id) });
  }
  const evidence = [...topics, ...replies, ...chooseEvidence(fallback, 'thread-activity', window.leadUrl)];
  return {
    source: 'nervos-talk',
    lastCollectedAt: snapshot.collection.lastCollectedAt,
    sourceObservedAt: snapshot.asOf,
    publishedInWindow: newTopics.length,
    repliesInWindow: replies.length,
    replyCoverage: stream.complete ? 'complete' : 'partial',
    repliesCollectedAt: stream.collectedAt,
    earlierThreadsWithLatestActivityInWindow: activeThreads.length,
    evidenceCount: evidence.length,
    scope: 'Published counts new topics only. Replies are separate public posts dated by their own creation, including on older threads. Cite the reply URL for an update. A null isTopicAuthor means unknown. Thread activity alone gives no evidence of what was said. Engagement is cumulative at observation time.',
    evidence,
  };
}

function collectReddit(snapshot, window, now) {
  const collectionStatus = snapshot?.status;
  const collected = parseTimestamp(snapshot?.lastCollectedAt);
  if (snapshot?.preview !== false || !['active', 'degraded', 'paused'].includes(collectionStatus)
    || !Number.isFinite(collected) || collected > now + toleranceMs
    || !Array.isArray(snapshot.items) || snapshot.items.length > maxRedditPosts) {
    throw new InputNotReady('Reddit production data is unavailable or invalid.');
  }
  const items = snapshot.items.map((row) => readTopic(row, 'reddit', now));
  if (new Set(items.map(({ id }) => id)).size !== items.length) {
    throw new InputNotReady('Duplicate records in the Reddit production snapshot.');
  }

  const inWindow = items.filter(({ published }) => published >= window.start && published < window.end);
  const partialCoverage = snapshot.coverageLimited === true || collectionStatus !== 'active' || collected < window.end || !snapshot.collectionStarted;
  const status = {
    collectionStatus, lastCollectedAt: snapshot.lastCollectedAt,
    ...(['normal', 'limited', 'unknown'].includes(snapshot.searchCoverage)
      ? { searchCoverage: snapshot.searchCoverage, pendingReviews: snapshot.pendingReviews ?? null } : {}),
  };
  if (partialCoverage && !inWindow.length) {
    return { status: { ...status, status: 'unavailable', reason: 'Reddit has no retained posts for the window and current collection coverage is unconfirmed.' } };
  }

  const evidence = chooseEvidence(inWindow, 'new-post', window.leadUrl);
  return {
    status: { ...status, status: partialCoverage ? 'partial' : 'included' },
    source: {
      source: 'reddit', lastCollectedAt: snapshot.lastCollectedAt, publishedInWindow: inWindow.length,
      estimatedDates: inWindow.some(item => item.publishedAtEstimated),
      evidenceCount: evidence.length, evidence,
      scope: 'Public Reddit topic titles and metadata found by the website collector. Even completed searches may miss posts. Search dates are estimated UTC calendar days. Score differs from likes. This snapshot omits bodies and comments.',
    },
  };
}

async function optionalReddit(window, now, loadSnapshot) {
  try {
    return collectReddit(await loadSnapshot(), window, now);
  } catch (error) {
    if (!(error instanceof InputNotReady)) throw error;
    return { status: { status: 'unavailable', reason: error.message } };
  }
}

export async function prepareDiscussionSummary({ date, leadUrl, xReceipts, snapshots, talkPostsPath, now = Date.now(), fetcher = fetch } = {}) {
  if (leadUrl !== undefined && (typeof leadUrl !== 'string' || ![...Object.values(topicUrls), replyUrl].some(pattern => pattern.test(leadUrl)))) {
    throw new Error('--lead-url must be a canonical X, Nervos Talk or Reddit evidence URL.');
  }
  const requestedDate = date ?? iso(now).slice(0, 10);
  const window = { ...summaryWindow(requestedDate, now), leadUrl };
  const receipts = readReceipts(xReceipts, window, now);
  const [x, talk, reddit, stream] = await Promise.all([
    snapshots?.[0] ?? fetchSnapshot(fetcher, '/api/grok-x/published', 'X'),
    snapshots?.[1] ?? fetchSnapshot(fetcher, '/api/nervos-talk?scope=combined', 'Nervos Talk'),
    optionalReddit(window, now, () => snapshots && snapshots.length >= 3
      ? snapshots[2] : fetchSnapshot(fetcher, '/api/reddit', 'Reddit')),
    resolveTalkPosts({ path: talkPostsPath, fetcher, start: window.start, stop: window.end, now,
      offline: Boolean(snapshots?.[1]) }),
  ]);
  const sources = [collectX(x, receipts, window, now), collectTalk(talk, window, now, stream)];
  if (reddit.source) sources.push(reddit.source);
  if (leadUrl && !sources.some(source => source.evidence.some(item => item.url === leadUrl))) {
    throw new InputNotReady('The requested Top Story is absent or ineligible for this UTC reporting window.');
  }
  return { date: requestedDate, window: { timeZone: 'UTC', startInclusive: iso(window.start), endExclusive: iso(window.end) },
    ...(leadUrl && { leadUrl }), sources, reddit: reddit.status };
}

async function main() {
  const { values } = parseArgs({ options: {
    date: { type: 'string' },
    'lead-url': { type: 'string' },
    'x-receipts': { type: 'string' },
    'x-snapshot': { type: 'string' },
    'forum-snapshot': { type: 'string' },
    'talk-posts': { type: 'string' },
    'reddit-snapshot': { type: 'string' },
    'without-reddit': { type: 'boolean' },
    help: { type: 'boolean' },
  } });
  if (values.help) {
    process.stdout.write('Usage: node scripts/prepare-discussion-summary.mjs --x-receipts <path> [--date YYYY-MM-DD] [--lead-url <url>]\n'
      + 'Use the exclusive UTC end date. --lead-url requires a canonical evidence URL as the first Top Story citation for this window.\n'
      + 'For connector-fetched snapshots, also supply --x-snapshot <path> --forum-snapshot <path>.\n'
      + 'Use --talk-posts <path> for a private post stream snapshot, including replies. Offline topic snapshots alone omit replies.\n'
      + 'Pass --reddit-snapshot <path> or --without-reddit to disable live Reddit fetches.\n'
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
  const redditPath = values['reddit-snapshot'];
  if (values['without-reddit'] && redditPath) throw new Error('Choose a Reddit snapshot or --without-reddit.');
  let provided = values['without-reddit'] ? [snapshots?.[0], snapshots?.[1], null] : snapshots;
  if (redditPath) {
    const reddit = await boundedJson(createReadStream(redditPath), maxResponseBytes).catch(() => null);
    provided = [snapshots?.[0], snapshots?.[1], reddit];
  }
  const input = await prepareDiscussionSummary({ date: values.date, leadUrl: values['lead-url'], xReceipts, snapshots: provided,
    talkPostsPath: values['talk-posts'] });
  process.stdout.write(`${JSON.stringify(input, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof InputNotReady ? 'Inputs not ready' : 'Invalid input'}: ${error.message}\n`);
    process.exitCode = 1;
  });
}
