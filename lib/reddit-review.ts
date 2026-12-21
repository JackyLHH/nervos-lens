import { discussionDayMs, isInDiscussionWindow } from "./discussion-window";
import { readRedditTopic, threadLink, type RedditTopic } from "./reddit-collection";

const reviewFields = new Set(["url", "title", "published", "score", "replyCount"]);

function reviewedTopic(value: unknown, now: number): RedditTopic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => !reviewFields.has(key))) return null;
  const { url, title, published, score, replyCount } = value as Record<string, unknown>;
  const link = threadLink(url);
  if (!link || typeof title !== "string" || title.length > 350 || !title.trim()
    || title.trim() === "[deleted]" || title.trim() === "[removed]" || typeof published !== "string"
    || (score != null && !Number.isSafeInteger(score))
    || (replyCount != null && (typeof replyCount !== "number" || !Number.isSafeInteger(replyCount) || replyCount < 0))) return null;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(published);
  const publishedAt = dateOnly ? published + "T00:00:00.000Z" : published;
  if (!isInDiscussionWindow(publishedAt, now)) return null;
  return readRedditTopic({
    ...link, source: "reddit", title, publishedAt, updatedAt: publishedAt, score, replyCount,
    publishedAtEstimated: false, publishedAtPrecision: dateOnly ? "day" : "time",
  });
}

// Reject a contradictory review instead of letting the order of search
// results silently change the UTC day. Never replace a known time with a day.
export function mergeReview(current: RedditTopic[], rows: unknown, now: number) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 50) return null;
  const topics = new Map(current.map(item => [item.id, item]));
  const ids = new Set<string>();
  let added = 0, updated = 0;
  for (const row of rows) {
    const item = reviewedTopic(row, now);
    if (!item) return null;
    const prior = topics.get(item.id);
    if (prior) {
      if (prior.subreddit.toLowerCase() !== item.subreddit.toLowerCase()) return null;
      if (!prior.publishedAtEstimated) {
        if (prior.publishedAt.slice(0, 10) !== item.publishedAt.slice(0, 10)) return null;
        if (prior.publishedAtPrecision === "time") {
          if (item.publishedAtPrecision === "time" && prior.publishedAt !== item.publishedAt) return null;
          item.publishedAt = item.updatedAt = prior.publishedAt;
          item.publishedAtPrecision = "time";
        }
      }
      item.score ??= prior.score;
      item.replyCount ??= prior.replyCount;
    }
    topics.set(item.id, item);
    ids.add(item.id);
  }
  const existing = new Map(current.map(item => [item.id, item]));
  for (const id of ids) {
    const old = existing.get(id);
    if (!old) added++;
    else if (JSON.stringify(old) !== JSON.stringify(topics.get(id))) updated++;
  }
  const items = [...topics.values()].filter(item => isInDiscussionWindow(item.publishedAt, now))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  return { items, receipt: { ids: [...ids], added, updated } };
}

export function reviewQueue(items: RedditTopic[], runs: { startedAt: string; candidateUrls?: string[] }[], now: number) {
  const pending = new Map<string, string>();
  const known = new Set(items.map(item => item.id));
  const start = Math.floor(now / discussionDayMs) * discussionDayMs - 7 * discussionDayMs;
  for (const run of runs.slice().reverse()) {
    if (Date.parse(run.startedAt) < start || !Array.isArray(run.candidateUrls)) continue;
    for (const url of run.candidateUrls) {
      const link = threadLink(url);
      if (link && !known.has(link.id)) pending.set(link.id, link.url);
    }
  }
  const estimates = items.filter(item => item.publishedAtEstimated && Date.parse(item.publishedAt) >= start);
  return { undated: [...pending.values()], estimated: estimates.map(item => item.url) };
}
