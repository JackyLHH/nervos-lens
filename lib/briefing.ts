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

function toEvent(activity: Activity): BriefingEvent {
  const { topic, publishedAt, latestAt, isNew, replyCount } = activity;
  const url = getExternalUrl(topic.url);
  const evidenceLink = url ? { sourceUrl: url } : {};
  const updatedAt = new Date(latestAt).toISOString();
  const platform = sourceLabels[topic.source];
  const publication = `This topic was published on ${platform}.`;
  const update = `This topic had new activity on ${platform}.`;
  const facts = [{ text: isNew ? publication : update, ...evidenceLink }];
  const timeline = [];

  if (publishedAt !== null) {
    timeline.push({ at: new Date(publishedAt).toISOString(), text: "Topic published", ...evidenceLink });
  }
  if (latestAt !== publishedAt) {
    timeline.push({ at: updatedAt, text: "Most recent activity", ...evidenceLink });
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
    category: isNew ? "New topic" : "Discussion update",
    summary: isNew ? publication : update,
    updatedAt,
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
  const events = ranked.slice(0, 4).map(toEvent);

  return {
    day,
    kind: "activity",
    summary: `${matches.length} ${matches.length === 1 ? "discussion was" : "discussions were"} posted or updated on ${sources}.`,
    events,
    scope: "Activity is grouped by Beijing calendar day. Open a discussion to see its timeline and original post.",
  };
}
