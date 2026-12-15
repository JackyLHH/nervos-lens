import { discussionDayMs, isInDiscussionWindow } from "./discussion-window";

export type SourceId = "x" | "reddit" | "nervos-talk" | "telegram";

export type Topic = {
  id: string;
  source: SourceId;
  title: string;
  author?: string;
  url: string;
  publishedAt: string;
  updatedAt: string;
  replyCount: number | null;
  viewCount?: number | null;
  likeCount?: number | null;
  repostCount?: number | null;
};

export type TopicMetric = "viewCount" | "likeCount" | "replyCount" | "repostCount";
export const topicCountFormat = new Intl.NumberFormat("en-US");

export function topicMetricValue(topic: Topic, metric: TopicMetric): number | null {
  const value = topic[metric];
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

type Evidence = { text: string; sourceUrl?: string };

export type BriefingEvent = {
  id: string;
  kind?: "activity";
  title: string;
  category: string;
  summary: string;
  updatedAt: string;
  replyCount?: number | null;
  status: "confirmed" | "unverified";
  timeline: (Evidence & { at: string })[];
  confirmed: Evidence[];
  unverified: Evidence[];
  sources: { platform: SourceId; title: string; url: string }[];
};

export type Briefing = {
  day: string;
  kind: "editorial" | "activity" | "empty";
  summary: string;
  events: BriefingEvent[];
  scope: string;
};

export const sourceLabels: Record<SourceId, string> = {
  x: "X",
  reddit: "Reddit",
  "nervos-talk": "Nervos Talk",
  telegram: "Telegram",
};

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const listFormat = new Intl.ListFormat("en-US");

function instant(value: number | string | null): number | null {
  if (value === null) return null;
  const time = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(new Date(time).getTime()) ? time : null;
}

/** An unavailable or invalid instant has no calendar day. */
export function beijingDay(value: number | string): string {
  const time = instant(value);
  if (time === null) return "";

  const parts = dayFormat.formatToParts(time);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return `${year}-${month}-${day}`;
}

export function getExternalUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

type Activity = {
  topic: Topic;
  publishedAt: number | null;
  latestAt: number;
  day: string;
  isNew: boolean;
  replyCount: number | null;
};

function findActivity(items: readonly Topic[], cutoff: number): Activity[] {
  const seen = new Map<string, Activity>();

  for (const topic of items) {
    const publishedAt = instant(topic.publishedAt);
    const updatedAt = instant(topic.updatedAt);
    if (publishedAt !== null && publishedAt > cutoff) continue;

    const eligibleUpdate = updatedAt !== null && updatedAt <= cutoff ? updatedAt : null;
    let latestAt = publishedAt;
    if (eligibleUpdate !== null && (publishedAt === null || eligibleUpdate > publishedAt)) {
      latestAt = eligibleUpdate;
    }
    if (latestAt === null) continue;

    const key = `${topic.source}/${topic.id}`;
    const existing = seen.get(key);
    if (existing && existing.latestAt >= latestAt) continue;

    const day = beijingDay(latestAt);
    const countWithinCutoff = updatedAt === null || updatedAt <= cutoff;
    const replyCount = countWithinCutoff && typeof topic.replyCount === "number" && Number.isSafeInteger(topic.replyCount) && topic.replyCount >= 0
      ? topic.replyCount
      : null;
    seen.set(key, {
      topic,
      publishedAt,
      latestAt,
      day,
      isNew: publishedAt !== null && beijingDay(publishedAt) === day,
      replyCount,
    });
  }

  return Array.from(seen.values());
}

function toEvent(activity: Omit<Activity, "day">, overview = false): BriefingEvent {
  const { topic, publishedAt, latestAt, isNew, replyCount } = activity;
  const url = getExternalUrl(topic.url);
  const evidenceLink = url ? { sourceUrl: url } : {};
  const updatedAt = new Date(latestAt).toISOString();
  const platform = sourceLabels[topic.source];
  const publication = overview ? `Posted on ${platform}.` : `This topic was published on ${platform}.`;
  const update = overview ? `New activity on ${platform}.` : `This topic had new activity on ${platform}.`;
  const facts = [{ text: isNew ? publication : update, ...evidenceLink }];
  const timeline = [];

  if (publishedAt !== null) {
    timeline.push({ at: new Date(publishedAt).toISOString(), text: overview ? "Posted" : "Topic published", ...evidenceLink });
  }
  if (latestAt !== publishedAt) {
    timeline.push({ at: updatedAt, text: overview ? "Updated" : "Most recent activity", ...evidenceLink });
    if (isNew) facts.push({ text: update, ...evidenceLink });
  }
  if (replyCount !== null) {
    facts.push({
      text: `The topic had ${replyCount} ${replyCount === 1 ? "reply" : "replies"} when collected.`,
      ...evidenceLink,
    });
  }

  return {
    id: `${topic.source}/${topic.id}`,
    kind: "activity",
    title: topic.title,
    category: overview ? (isNew ? "New post" : "Updated thread") : (isNew ? "New topic" : "Discussion update"),
    summary: isNew ? publication : update,
    updatedAt,
    ...(overview ? { replyCount } : {}),
    status: "confirmed",
    timeline,
    confirmed: facts,
    unverified: [],
    sources: url ? [{ platform: topic.source, title: topic.title, url }] : [],
  };
}

function isCalendarDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && beijingDay(`${day}T00:00:00+08:00`) === day;
}

export function deriveBriefing(
  items: readonly Topic[],
  asOf: string | null,
  now: number | null,
  editorial?: Briefing,
): Briefing {
  const currentTime = instant(now);
  const snapshotTime = instant(asOf);
  const cutoff = Math.min(currentTime ?? Infinity, snapshotTime ?? Infinity);
  const activities = findActivity(items, cutoff);
  const latestDay = activities.reduce((latest, activity) => activity.day > latest ? activity.day : latest, "");
  const referenceTime = currentTime ?? snapshotTime;
  const currentDay = referenceTime === null ? latestDay : beijingDay(referenceTime);

  if (editorial?.kind === "editorial" && isCalendarDay(editorial.day)) {
    const day = editorial.day;
    const isReferenceDay = day === currentDay;
    const isLatestPast = (!currentDay || day < currentDay) && day >= latestDay;
    if (isReferenceDay || isLatestPast) return editorial;
  }

  const day = latestDay || currentDay;
  if (!latestDay) {
    return {
      day,
      kind: "empty",
      summary: "No public discussions have been collected yet.",
      events: [],
      scope: "Briefings use calendar days in Beijing time.",
    };
  }

  const matches = activities.filter((activity) => activity.day === day);
  const sources = listFormat.format([...new Set(matches.map((activity) => sourceLabels[activity.topic.source]))]);
  const ranked = matches.sort((first, second) => {
    const firstSubstantive = first.isNew || (first.replyCount ?? 0) > 0;
    const secondSubstantive = second.isNew || (second.replyCount ?? 0) > 0;
    return Number(secondSubstantive) - Number(firstSubstantive) || second.latestAt - first.latestAt;
  });
  const events = ranked.slice(0, 4).map((activity) => toEvent(activity));

  return {
    day,
    kind: "activity",
    summary: `${matches.length} ${matches.length === 1 ? "discussion was" : "discussions were"} posted or updated on ${sources}.`,
    events,
    scope: "Activity is grouped by Beijing calendar day. Open a discussion to see its timeline and original post.",
  };
}

type OverviewActivity = Omit<Activity, "day"> & { observedAt: number };
const overviewSources = new Set<SourceId>(["x", "nervos-talk", "reddit"]);
const discussionHighlightLimit = 10;

function overviewTimestamp(value: string): number | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return null;
  const day = new Date(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== match[1]) return null;
  return instant(value);
}

function overviewActivities(items: readonly Topic[], now: number): Map<string, OverviewActivity> {
  const seen = new Map<string, OverviewActivity>();
  for (const topic of items) {
    if (!overviewSources.has(topic.source) || !topic.id.trim() || !topic.title.trim() || !getExternalUrl(topic.url)) continue;

    const publishedAt = overviewTimestamp(topic.publishedAt);
    if (publishedAt === null || publishedAt > now) continue;

    const updatedAt = overviewTimestamp(topic.updatedAt);
    const observedAt = updatedAt !== null && updatedAt > publishedAt && updatedAt <= now ? updatedAt : publishedAt;
    // Updates on X or Reddit may be metric checks. Only forum activity can advance the timeline.
    const latestAt = topic.source === "nervos-talk" ? observedAt : publishedAt;
    const id = `${topic.source}/${topic.id}`;
    const existing = seen.get(id);
    if (existing && (existing.latestAt > latestAt || (existing.latestAt === latestAt && existing.observedAt >= observedAt))) continue;

    seen.set(id, {
      topic,
      publishedAt,
      latestAt,
      observedAt,
      isNew: publishedAt >= now - discussionDayMs,
      replyCount: updatedAt !== null && updatedAt > now ? null : topicMetricValue(topic, "replyCount"),
    });
  }
  return seen;
}

export function deriveDiscussionOverview(items: readonly Topic[], now: number | null, availableSources: readonly SourceId[]): {
  briefing: Briefing;
  counts: { newPosts: number; updatedThreads: number; bySource: { id: SourceId; newPosts: number }[] };
} {
  const currentTime = instant(now);
  const bySource = new Map<SourceId, { id: SourceId; newPosts: number }>(
    [...new Set(availableSources)].filter((id) => overviewSources.has(id)).map((id) => [id, { id, newPosts: 0 }]),
  );
  const counts = { newPosts: 0, updatedThreads: 0, bySource: [...bySource.values()] };
  const scope = bySource.size
    ? `Past 24 hours, based on public discussions collected from ${listFormat.format([...bySource.keys()].map((id) => sourceLabels[id]))}.`
    : "Past 24 hours of collected public discussions.";
  const day = currentTime === null ? "" : beijingDay(currentTime);
  const matches: OverviewActivity[] = [];

  if (currentTime !== null && bySource.size) {
    const cutoff = currentTime - discussionDayMs;
    for (const activity of overviewActivities(items, currentTime).values()) {
      const source = bySource.get(activity.topic.source);
      if (!source || activity.latestAt < cutoff) continue;
      if (activity.isNew) {
        source.newPosts += 1;
        counts.newPosts += 1;
      } else counts.updatedThreads += 1;
      matches.push(activity);
    }
  }

  if (matches.length === 0) {
    const summary = currentTime === null || !bySource.size
      ? "No public discussion data is available yet."
      : "No new posts or forum updates were collected in the past 24 hours.";
    return { briefing: { day, kind: "empty", summary, events: [], scope }, counts };
  }

  const ranked = matches.sort((first, second) =>
    (second.replyCount ?? -1) - (first.replyCount ?? -1) || second.latestAt - first.latestAt);
  const topBySource = new Map<SourceId, OverviewActivity>();
  for (const activity of ranked) {
    if (!topBySource.has(activity.topic.source)) topBySource.set(activity.topic.source, activity);
  }
  const selected = new Set(topBySource.values());
  for (const activity of ranked) {
    if (selected.size >= discussionHighlightLimit) break;
    selected.add(activity);
  }
  const events = ranked.filter((activity) => selected.has(activity)).map((activity) => toEvent(activity, true));
  const { newPosts, updatedThreads } = counts;
  const posted = `${topicCountFormat.format(newPosts)} new ${newPosts === 1 ? "post" : "posts"}`;
  const updated = `${topicCountFormat.format(updatedThreads)} existing Nervos Talk ${updatedThreads === 1 ? "thread" : "threads"} with new activity`;
  const summary = `Collected ${bySource.has("nervos-talk") ? `${posted} and ${updated}` : posted} in the past 24 hours.`;
  return { briefing: { day, kind: "activity", summary, events, scope }, counts };
}

export function findDiscussionOverviewEvent(items: readonly Topic[], now: number | null, id: string): BriefingEvent | null {
  const currentTime = instant(now);
  if (currentTime === null) return null;
  const matching = items.filter((topic) => `${topic.source}/${topic.id}` === id && isInDiscussionWindow(topic.publishedAt, currentTime));
  const activity = overviewActivities(matching, currentTime).get(id);
  if (!activity) return null;
  return toEvent({ ...activity, isNew: activity.isNew || activity.latestAt === activity.publishedAt }, true);
}
