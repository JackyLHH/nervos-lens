import { isCommunitySentiment, type CommunitySentiment } from "./community-sentiment";
import { isEditionActivity, type DeveloperActivitySnapshot } from "./developer-activity";
import { isDiscussionNotes, type DiscussionNotes } from "./discussion-notes";
import { getExternalUrl, type Topic } from "./briefing";
import {
  discussionSummaryArchiveDays, discussionSummaryHighlightLimit, isDiscussionSummaryCategory, type DiscussionSummaryCategory,
} from "./discussion-summary-categories";
import { discussionDayMs } from "./discussion-window";
import { isEditionCover, type EditionCover } from "./edition-artwork";
import { isDailyActivity, readDiscussionSummarySources, redditDiscussionUrl, type DailyActivity } from "./discussion-summary-sources";

export { discussionSummaryArchiveDays };

const sourceHosts = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com", "talk.nervos.org"]);
const featuredLimit = 10;
const featuredFields = new Set(["id", "source", "title", "url", "publishedAt", "updatedAt", "replyCount", "viewCount", "likeCount"]);
const featuredUrls = {
  x: /^https:\/\/x\.com\/(?<author>[A-Za-z0-9_]{1,15})\/status\/(?<id>[1-9]\d{0,19})$/,
  "nervos-talk": /^https:\/\/talk\.nervos\.org\/t\/(?<id>[1-9]\d{0,15})$/,
  reddit: redditDiscussionUrl,
};

type SummaryHighlight = { category?: DiscussionSummaryCategory; title?: string; detail: string; urls: string[] };

export type PublishedDiscussionSummary = {
  windowStart: string;
  windowEnd: string;
  generatedAt: string;
  sources: NonNullable<ReturnType<typeof readDiscussionSummarySources>>;
  highlights: SummaryHighlight[];
  cover?: EditionCover;
  sentiment?: CommunitySentiment;
  dailyActivity?: DailyActivity;
  developerActivity?: DeveloperActivitySnapshot | null;
  discussionNotes?: DiscussionNotes;
  featuredDiscussions: Topic[];
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function summaryTime(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  return Date.parse(value);
}

function isCount(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 0);
}

function summaryHighlight(value: unknown, includeReddit: boolean): SummaryHighlight | null {
  const row = record(value);
  if (!row) return null;
  const title = typeof row.title === "string" ? row.title.trim() : undefined;
  const detail = typeof row.detail === "string" ? row.detail.trim() : "";
  if ((row.title !== undefined && !title) || !detail || !Array.isArray(row.urls) || row.urls.length === 0) return null;

  let category: DiscussionSummaryCategory | undefined;
  if (Object.hasOwn(row, "category")) {
    if (!isDiscussionSummaryCategory(row.category)) return null;
    category = row.category;
  }

  const urls = new Set<string>();
  for (const value of row.urls) {
    const url = typeof value === "string" ? getExternalUrl(value) : null;
    if (!url) return null;
    const { hostname, port } = new URL(url);
    if (port || !(sourceHosts.has(hostname) || includeReddit && redditDiscussionUrl.test(url))) return null;
    urls.add(url);
  }
  return { ...(category && { category }), ...(title && { title }), detail, urls: [...urls] };
}

function featuredDiscussion(value: unknown, start: number, end: number): Topic | null {
  const row = record(value);
  if (!row || (row.source !== "x" && row.source !== "nervos-talk" && row.source !== "reddit") || typeof row.url !== "string"
    || typeof row.title !== "string" || row.title.length > (row.source === "x" ? 500 : 350)
    || Object.keys(row).some((field) => !featuredFields.has(field))) return null;

  const { source, url, replyCount } = row;
  const viewCount = Object.hasOwn(row, "viewCount") ? row.viewCount : null;
  const likeCount = Object.hasOwn(row, "likeCount") ? row.likeCount : null;
  const match = featuredUrls[source].exec(url)?.groups;
  if (!match || url !== url.trim() || (source === "nervos-talk" && !Number.isSafeInteger(Number(match.id)))) return null;

  const id = `${source}:${match.id}`;
  const title = row.title.trim();
  const published = summaryTime(row.publishedAt);
  const updated = summaryTime(row.updatedAt);
  if (id !== row.id || !title
    || !Number.isFinite(published) || !Number.isFinite(updated) || published > updated || updated < start || updated >= end
    || (source === "reddit" && published !== updated)
    || !isCount(replyCount) || !isCount(viewCount) || !isCount(likeCount)) return null;

  return {
    id, source, title, url, publishedAt: new Date(published).toISOString(), updatedAt: new Date(updated).toISOString(),
    replyCount, viewCount, likeCount, ...(match.author && { author: match.author }), ...(match.subreddit && { subreddit: match.subreddit }),
  };
}

export function readDiscussionSummary(value: unknown): PublishedDiscussionSummary | null {
  const summary = record(value);
  const sources = readDiscussionSummarySources(summary?.sources);
  if (!summary || !sources) return null;

  if (!Array.isArray(summary.highlights) || summary.highlights.length > discussionSummaryHighlightLimit) return null;

  const start = summaryTime(summary.windowStart);
  const end = summaryTime(summary.windowEnd);
  const generated = summaryTime(summary.generatedAt);
  if (start % discussionDayMs !== 0 || end - start !== discussionDayMs || !Number.isFinite(generated) || generated < end) return null;

  const featured = Object.hasOwn(summary, "featuredDiscussions") ? summary.featuredDiscussions : [];
  if (!Array.isArray(featured) || featured.length > featuredLimit) return null;
  const featuredDiscussions: Topic[] = [];
  const featuredIds = new Set<string>();
  for (const value of featured) {
    const discussion = featuredDiscussion(value, start, end);
    if (!discussion || discussion.source === "telegram" || !sources.includes(discussion.source) || featuredIds.has(discussion.id)) return null;
    featuredIds.add(discussion.id);
    featuredDiscussions.push(discussion);
  }

  const highlights: SummaryHighlight[] = [];
  let categorized: boolean | undefined;
  for (const value of summary.highlights) {
    const highlight = summaryHighlight(value, sources.includes("reddit"));
    if (!highlight) return null;
    const hasCategory = highlight.category !== undefined;
    if (categorized !== undefined && hasCategory !== categorized) return null;
    categorized = hasCategory;
    highlights.push(highlight);
  }

  const cover = summary.cover;
  if (cover !== undefined && (!isEditionCover(cover) || !highlights.length)) return null;
  const day = new Date(start).toISOString().slice(0, 10);
  return {
    ...(cover && { cover }),
    ...(isDailyActivity(summary.dailyActivity) && { dailyActivity: summary.dailyActivity }),
    ...(summary.developerActivity === null || isEditionActivity(summary.developerActivity, end)
      ? { developerActivity: summary.developerActivity } : {}),
    ...(isCommunitySentiment(summary.sentiment, day) && { sentiment: summary.sentiment }),
    ...(isDiscussionNotes(summary.discussionNotes, new Set(highlights.flatMap(h => h.urls)))
      && { discussionNotes: summary.discussionNotes }),
    windowStart: new Date(start).toISOString(),
    windowEnd: new Date(end).toISOString(),
    generatedAt: new Date(generated).toISOString(),
    sources,
    highlights,
    featuredDiscussions,
  };
}

export function readDiscussionSummaryArchive(value: unknown): PublishedDiscussionSummary[] {
  const archive = record(value);
  if (!archive) return [];
  const candidates = Object.hasOwn(archive, "issues") ? archive.issues : [archive];
  if (!Array.isArray(candidates)) return [];

  const byDay = new Map<string, PublishedDiscussionSummary>();
  for (const candidate of candidates) {
    const issue = readDiscussionSummary(candidate);
    if (!issue) continue;
    const day = issue.windowEnd.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, issue);
  }

  return [...byDay.values()]
    .sort((first, second) => second.windowEnd.localeCompare(first.windowEnd))
    .slice(0, discussionSummaryArchiveDays);
}
