// Run after preserve-briefings. Only public, single-day aggregates leave this process.
import { createHash, randomUUID } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import archive from '../data/discussion-summary.json' with { type: 'json' };
import bundledRegistry from '../data/project-registry.json' with { type: 'json' };
import { activityDays, forumFollowUps } from '../lib/analysis-activity.ts';
import { analysisStart, analysisWindowDays, editionBreakdown, reportingDates } from '../lib/analysis.ts';
import { isCommunitySentiment } from '../lib/community-sentiment.ts';
import { isDiscussionNotes, questionHistory } from '../lib/discussion-notes.ts';
import { discussionSummaryCategories } from '../lib/discussion-summary-categories.ts';
import { isDailyActivity } from '../lib/discussion-summary-sources.ts';
import { discussionDayMs, discussionRetentionDays } from '../lib/discussion-window.ts';
import { createProjectMatcher, projectSpotlight } from '../lib/project-spotlight.ts';
import { siteOrigin } from '../lib/site-origins.ts';
import { validateRegistry } from './project-registry.mjs';

const paths = { x: '/api/grok-x/published', reddit: '/api/reddit', 'nervos-talk': '/api/nervos-talk?scope=activity' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const count = n => Number.isSafeInteger(n) && n >= 0;

// The weekly agent is bundled once. Refresh its data without fetching executable code.
async function publishedMatcher(fetcher) {
  try {
    const response = await fetcher('https://raw.githubusercontent.com/JackyLHH/nervos-lens/main/data/project-registry.json',
      { method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error();
    const registry = await response.json();
    if (!isDeepStrictEqual(registry.seed, bundledRegistry.seed)
      || !isDeepStrictEqual(registry.entries.slice(0, bundledRegistry.entries.length), bundledRegistry.entries)) throw new Error();
    validateRegistry(registry);
    return createProjectMatcher(registry);
  } catch {
    throw new Error('Cannot verify the published project registry. Retry preserve-analysis.');
  }
}

async function feed(source, fetcher) {
  const url = siteOrigin + paths[source];
  try {
    const res = await fetcher(url, { method: 'GET', signal: AbortSignal.timeout(60_000), redirect: 'error', cache: 'no-store' });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const status = data.status ?? data.sources?.find(s => s.id === source)?.status;
    if (data.preview || !Array.isArray(data.items) || (status === 'degraded' && !data.items.length) || !data.items.every(item =>
      item?.source === source && typeof item.id === 'string' && typeof item.title === 'string'
      && typeof item.url === 'string' && Number.isFinite(Date.parse(item.publishedAt))
      && (item.talkReplies ?? []).every(r => count(r.id) && count(r.postNumber) && Number.isFinite(Date.parse(r.publishedAt))
        && typeof r.url === 'string' && (r.summary == null || typeof r.summary === 'string')))) throw new Error();
    return data;
  } catch (error) {
    // Do not log response bodies or freeze transport failures into a permanent daily file.
    throw new Error(source + (error.name === 'TimeoutError' ? ' timed out' : ' feed unavailable or invalid') + '. Retry preserve-analysis.');
  }
}

async function stat(path) {
  try { return await lstat(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function readArchiveFile(path) {
  const info = await stat(path);
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1 || info.size > 1024 * 1024) throw new Error('Unsafe archive file: ' + path);
  return readFile(path);
}

function issueFor(day, bytes, issues) {
  const data = JSON.parse(bytes);
  const { windowStart, windowEnd, generatedAt, topStory, sentiment, telegram } = data;
  if (data.publication !== 'Nervos Lens' || data.reportingDate !== day || Date.parse(windowStart) !== Date.parse(day)
    || Date.parse(windowEnd) !== Date.parse(day) + discussionDayMs || !Number.isFinite(Date.parse(generatedAt))
    || !Array.isArray(data.highlights) || (sentiment != null && !isCommunitySentiment(sentiment, day))) {
    throw new Error('Invalid public edition for ' + day);
  }
  // Dated JSON separates the lead story and may omit the publisher's counts and notes.
  const highlights = topStory ? [topStory, ...data.highlights] : data.highlights;
  const local = issues.find(issue => Date.parse(issue.windowStart) === Date.parse(windowStart)
    && Date.parse(issue.windowEnd) === Date.parse(windowEnd) && Date.parse(issue.generatedAt) === Date.parse(generatedAt));
  const dailyActivity = data.dailyActivity ?? local?.dailyActivity;
  const notes = data.discussionNotes ?? local?.discussionNotes;
  const issue = { windowStart, windowEnd, highlights, dailyActivity: isDailyActivity(dailyActivity) ? dailyActivity : undefined,
    discussionNotes: isDiscussionNotes(notes, new Set(highlights.flatMap(item => item.urls))) ? notes : undefined };
  const summary = telegram?.date === day && count(telegram.messageCount) && count(telegram.participantCount)
    && Array.isArray(telegram.paragraphs) && telegram.paragraphs.every(p => typeof p === 'string') ? telegram : null;
  const watch = issue.discussionNotes ? questionHistory([issue], summary ? [summary] : [], day, 1) : null;
  const whatToWatch = watch && { total: watch.length, ...Object.fromEntries(['open', 'updated', 'responded', 'resolved']
    .map(key => [key, watch.filter(row => row.status === key).length])) };
  const supplementSha256 = sha(JSON.stringify([issue.dailyActivity, whatToWatch]));
  return { day, issue, summary, sentiment, market: data.market, whatToWatch, editionSha256: sha(bytes), supplementSha256 };
}

function dailyFile(entry, activity, observed, stories, projects, followUps, feeds, now) {
  const { day, market, sentiment, editionSha256, supplementSha256, whatToWatch } = entry;
  const { counts, topics, replies, estimated, participants, snapshot } = activity;
  const start = Date.parse(day);
  const incompleteFeeds = Object.keys(paths).filter(source => {
    const feed = feeds[source];
    const status = feed.status ?? feed.sources?.find(s => s.id === source)?.status;
    const through = Date.parse(feed.lastCollectedAt ?? feed.collection?.lastCollectedAt ?? feed.asOf);
    return status !== 'active' || feed.coverageLimited === true || feed.collection?.complete === false || !(through >= start + discussionDayMs)
      || start < now - discussionRetentionDays * discussionDayMs
      || (feed.hasMore && !feed.items.some(item => Date.parse(item.publishedAt) <= start));
  });
  const talk = counts['nervos-talk'] !== null;
  const repliesPartial = snapshot?.repliesPartial ?? incompleteFeeds.includes('nervos-talk');
  const forumFollowUpsPartial = repliesPartial || incompleteFeeds.includes('nervos-talk') || observed.replies < replies;
  const partialTelegram = !entry.summary || !!sentiment?.gaps.some(gap => gap.startsWith('telegram:'));
  const today = sentiment?.today;
  const mood = today?.mood;
  const money = key => Number.isFinite(market?.[key]) && market[key] > 0 ? market[key] : null;
  return {
    version: 1, reportingDate: day, timeZone: 'UTC', editionSha256, supplementSha256,
    sentiment: today ? {
      sample: today.sample, sources: today.sources, comparable: day >= analysisStart,
      topics: today.topics.map(({ name }, i) => ({ rank: i + 1, name })), mood,
      netMoodPp: mood ? mood.positive - mood.negative : null,
      partial: sentiment.partial, gaps: sentiment.gaps,
    } : null,
    market: { closeUsd: money('closeUsd'), marketCapUsd: money('marketCapUsd'), hashRatePhs: money('hashRatePhs') },
    activity: { x: counts.x, reddit: counts.reddit, topics: talk || snapshot ? topics : null,
      replies: talk && (replies || !repliesPartial) ? replies : null },
    telegram: entry.summary ? { messageCount: counts.telegram, participantCount: participants,
      messagesPerUser: participants ? counts.telegram / participants : null } : null,
    categories: stories && Object.fromEntries(discussionSummaryCategories.map(name =>
      [name, stories.filter(item => item.category === name).length])),
    projectMentions: projects,
    forumFollowUps: followUps.length || (talk && !forumFollowUpsPartial) ? {
      total: followUps.length, inBriefings: followUps.filter(row => row.picked).length,
      authorReplies: followUps.filter(row => row.reply.isTopicAuthor).length,
      questions: followUps.filter(row => row.kind === 'Question').length,
      updates: followUps.filter(row => row.kind !== 'Reply' && row.kind !== 'Question').length,
    } : null,
    whatToWatch, developerMomentum: null,
    coverage: { incompleteFeeds, dailyActivitySnapshot: !!snapshot, redditSnapshot: snapshot?.reddit != null,
      repliesPartial, redditPartial: !!snapshot?.redditPartial || incompleteFeeds.includes('reddit'),
      redditEstimated: estimated, telegramPartial: partialTelegram,
      forumFollowUpsPartial, projectMentionsPartial: !!incompleteFeeds.length || partialTelegram || estimated
        || forumFollowUpsPartial || observed.topics < topics || (observed.counts.x ?? 0) < (counts.x ?? 0)
        || (observed.counts.reddit ?? 0) < (counts.reddit ?? 0) },
    methods: {
      feeds: paths, activity: 'Use published totals when available. Late Reddit discoveries can raise the count. For Reddit, zero means no threads were recorded and null means the count is unknown. Search coverage can be incomplete.',
      sentiment: 'Only the reporting day contributes to mood and ranks. Coverage flags refer to the published edition.',
      editorial: 'Dated edition including the lead story. What to Watch counts updates supported by that day’s public references.',
      projects: 'Nonzero mentions in public titles and reply excerpts, deduplicated by text. Telegram counts once per project per daily summary.',
      forum: 'Replies to earlier UTC days’ topics. Author and briefing counts may overlap other counts.',
      market: 'Edition quotes from CoinGecko (USD, UTC) and CKB Explorer (PH/s, UTC+8).',
      developerMomentum: 'CKB Pulse rolling windows are not historical UTC-day observations.',
    },
  };
}

export async function preserveAnalysis(repo, fetcher = fetch, { now = Date.now(), issues = archive.issues, published = false } = {}) {
  const root = resolve(repo);
  if (!(await lstat(root)).isDirectory()) throw new Error('Unsafe archive directory.');
  const end = new Date(now - discussionDayMs).toISOString().slice(0, 10);
  const dates = reportingDates(end, analysisWindowDays);
  const pending = [];
  // Bound work by the recoverable feed window, never by the age of the Git archive.
  for (const day of dates) {
    let folder = root;
    for (const part of [day.slice(0, 4), day.slice(5, 7), day]) {
      folder = join(folder, part);
      const info = await stat(folder);
      if (info && !info.isDirectory()) throw new Error('Unsafe archive directory: ' + folder);
    }
    const bytes = await readArchiveFile(join(folder, 'Nervos-Today-' + day + '.json'));
    if (!bytes) continue;
    const path = join(folder, 'analysis.json');
    const entry = issueFor(day, bytes, issues);
    const existing = await readArchiveFile(path);
    if (existing) {
      const previous = JSON.parse(existing);
      if (previous.version !== 1 || previous.reportingDate !== day) throw new Error('Unexpected analysis file for ' + day);
      if (previous.editionSha256 === entry.editionSha256 && !issues.some(issue =>
        issue.windowStart?.slice(0, 10) === day && issue.generatedAt === JSON.parse(bytes).generatedAt)) continue;
      if (previous.editionSha256 === entry.editionSha256 && previous.supplementSha256 === entry.supplementSha256) continue;
    }
    pending.push({ ...entry, path });
  }
  if (!pending.length) return { changed: [] };
  const identify = published ? await publishedMatcher(fetcher) : undefined;
  const feeds = Object.fromEntries(await Promise.all(Object.keys(paths).map(async s => [s, await feed(s, fetcher)])));
  const items = Object.values(feeds).flatMap(data => data.items);
  const telegram = pending.map(e => e.summary).filter(Boolean);
  const editions = pending.map(e => e.issue);
  const args = [end, analysisWindowDays, editions];
  // Match the public Analysis page. Only completed searches can fill missing
  // Reddit counts with zero. An older feed without this field remains usable.
  const searchedDays = Array.isArray(feeds.reddit.searchedDays) ? feeds.reddit.searchedDays : [];
  const activity = activityDays(items, telegram, ...args, feeds.reddit.status === 'active' && !feeds.reddit.coverageLimited, searchedDays);
  const observed = activityDays(items, [], end, analysisWindowDays);
  const replies = forumFollowUps(items, ...args);
  const { rows } = projectSpotlight(items, telegram, ...args, identify);
  const breakdown = editionBreakdown(editions, dates);
  const outputs = pending.map(entry => {
    const i = dates.indexOf(entry.day);
    const projects = Object.fromEntries(rows.filter(row => row.daily[i])
      .sort((a, b) => b.daily[i] - a.daily[i] || a.name.localeCompare(b.name, 'en')).map(row => [row.name, row.daily[i]]));
    return dailyFile(entry, activity[i], observed[i], breakdown[i].stories, projects, replies.filter(r => r.date === entry.day), feeds, now);
  });
  for (const [i, { path }] of pending.entries()) {
    const temp = path + '.' + randomUUID();
    await writeFile(temp, JSON.stringify(outputs[i], null, 2) + '\n', { flag: 'wx' });
    try { await rename(temp, path); } catch (error) { await unlink(temp); throw error; }
  }
  return { changed: pending.map(entry => entry.day) };
}

if (import.meta.main) {
  const { values: { repo, published } } = parseArgs({ options: { repo: { type: 'string' }, published: { type: 'boolean' } } });
  if (!repo) throw new Error('Usage: node scripts/preserve-analysis.mjs --repo <archive-checkout>');
  // The installed weekly job reads only public data. Never fetch or execute remote scripts.
  let issues = archive.issues;
  if (published) {
    const response = await fetch('https://raw.githubusercontent.com/JackyLHH/nervos-lens/main/data/discussion-summary.json',
      { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('Cannot verify published reporting dates. Retry the archive.');
    issues = (await response.json()).issues;
    if (!Array.isArray(issues) || !issues.length) throw new Error('No public reporting dates.');
  }
  console.log(JSON.stringify(await preserveAnalysis(repo, fetch, { issues, published })));
}
