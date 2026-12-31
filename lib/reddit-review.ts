import { discussionDayMs, discussionRetentionDays, isInDiscussionWindow } from "./discussion-window";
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

// Kept only in the private snapshot. Never include page text or search parameters.
export type ReviewDecision = { url: string; status: "pending" | "excluded"; at: string };
type ReviewRun = { startedAt: string; candidateUrls?: string[] };

function reviewStart(now: number) {
  return Math.floor(now / discussionDayMs) * discussionDayMs - 7 * discussionDayMs;
}

export function readDecisions(value: unknown, now: number): ReviewDecision[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 5000) throw new Error("Invalid review history.");
  const result: ReviewDecision[] = [];
  for (const entry of value) {
    const link = threadLink(entry?.url);
    if (!link || !["pending", "excluded"].includes(entry.status)
      || typeof entry.at !== "string" || !Number.isFinite(Date.parse(entry.at))) {
      throw new Error("Invalid review decision.");
    }
    const start = entry.status === "pending" ? reviewStart(now) : now - discussionRetentionDays * discussionDayMs;
    if (Date.parse(entry.at) >= start) result.push({ url: link.url, status: entry.status, at: entry.at });
  }
  return result;
}

export function excludedThreads(decisions: ReviewDecision[]) {
  return new Set(decisions.filter(row => row.status === "excluded").map(row => row.url.toLowerCase()));
}

export function reviewQueue(items: RedditTopic[], runs: ReviewRun[], now: number, decisions: ReviewDecision[] = []) {
  const pending = new Map<string, string>();
  const known = new Set(items.map(item => item.id));
  const start = reviewStart(now);
  const excluded = excludedThreads(decisions);
  function enqueue(url: string) {
    const link = threadLink(url);
    if (link && !known.has(link.id) && !excluded.has(link.url.toLowerCase())) pending.set(link.id, link.url);
  }
  for (const run of runs.slice().reverse()) {
    if (Date.parse(run.startedAt) < start || !Array.isArray(run.candidateUrls)) continue;
    for (const url of run.candidateUrls) enqueue(url);
  }
  for (const row of decisions) {
    if (row.status === "pending" && Date.parse(row.at) >= start) enqueue(row.url);
  }
  const estimates = items.filter(item => item.publishedAtEstimated && Date.parse(item.publishedAt) >= start);
  return { undated: [...pending.values()], estimated: estimates.map(item => item.url) };
}

// Accept individual decisions only. A stale review cannot replace the entire
// queue, dismiss another thread, or remove a verified item.
export function decideReviews(current: RedditTopic[], runs: ReviewRun[], history: ReviewDecision[], rows: unknown, now: number) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 50) return null;
  const decisions = new Map(history.map(row => [threadLink(row.url)!.id, row]));
  const queue = reviewQueue(current, runs, now, history);
  const undated = new Map(queue.undated.map(url => [threadLink(url)!.id, url]));
  const topics = new Map(current.map(item => [item.id, item]));
  const ids = new Set<string>();
  let changed = 0;
  for (const row of rows) {
    const link = threadLink(row?.url);
    if (!link || ids.has(link.id) || Object.keys(row).some(key => key !== "url" && key !== "status")
      || (row.status !== "excluded" && row.status !== "pending")) return null;
    ids.add(link.id);
    const prior = decisions.get(link.id);
    const item = topics.get(link.id);
    const known = item?.url ?? undated.get(link.id) ?? prior?.url;
    if ((known && known.toLowerCase() !== link.url.toLowerCase()) || (item && !item.publishedAtEstimated)) return null;
    if (prior?.status === row.status) continue;
    if (row.status === "pending") {
      if (prior?.status === "excluded") return null;
      if (known) continue;
    } else {
      if (!known) return null;
      topics.delete(link.id); // Only a confirmed unrelated estimate can leave the public feed.
    }
    decisions.set(link.id, { url: link.url, status: row.status, at: new Date(now).toISOString() });
    changed++;
  }
  if (decisions.size > 5000) return null;
  const items = [...topics.values()];
  const next = [...decisions.values()];
  const remaining = reviewQueue(items, runs, now, next);
  return { items, decisions: next, receipt: { ids: [...ids], changed,
    pendingReviews: remaining.undated.length + remaining.estimated.length } };
}
