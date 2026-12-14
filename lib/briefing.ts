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
};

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

const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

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

function toEvent(activity: Activity, isToday: boolean): BriefingEvent {
  const { topic, publishedAt, latestAt, isNew, replyCount } = activity;
  const url = getExternalUrl(topic.url);
  const evidenceLink = url ? { sourceUrl: url } : {};
  const updatedAt = new Date(latestAt).toISOString();
  const platform = sourceLabels[topic.source];
  const dayLabel = isToday ? "今日" : "当日";
  const publication = `该主题${dayLabel}在 ${platform} 公开发布。`;
  const update = `该主题${dayLabel}在 ${platform} 有新活动。`;
  const facts = [{ text: isNew ? publication : update, ...evidenceLink }];
  const timeline = [];

  if (publishedAt !== null) {
    timeline.push({ at: new Date(publishedAt).toISOString(), text: "主题发布", ...evidenceLink });
  }
  if (latestAt !== publishedAt) {
    timeline.push({ at: updatedAt, text: "最近一次活动", ...evidenceLink });
    if (isNew) facts.push({ text: update, ...evidenceLink });
  }
  if (replyCount !== null) {
    facts.push({ text: `快照记录的累计回复数为 ${replyCount} 条。`, ...evidenceLink });
  }

  return {
    id: `${topic.source}/${topic.id}`,
    kind: "activity",
    title: topic.title,
    category: isNew ? "新主题" : "讨论更新",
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
      summary: "暂无可生成简报的公开主题活动。",
      events: [],
      scope: "简报按北京时间自然日汇总已收录的公开主题。",
    };
  }

  const isToday = currentTime !== null && day === currentDay;
  const matches = activities.filter((activity) => activity.day === day);
  const sources = [...new Set(matches.map((activity) => sourceLabels[activity.topic.source]))].join("、");
  const ranked = matches.sort((first, second) => {
    const firstSubstantive = first.isNew || (first.replyCount ?? 0) > 0;
    const secondSubstantive = second.isNew || (second.replyCount ?? 0) > 0;
    return Number(secondSubstantive) - Number(firstSubstantive) || second.latestAt - first.latestAt;
  });
  const events = ranked.slice(0, 4).map((activity) => toEvent(activity, isToday));
  const capture = snapshotTime === null ? "" : `最近一次成功采集时间为 ${timeFormat.format(snapshotTime)}（北京时间）。`;

  return {
    day,
    kind: "activity",
    summary: `${sources} 有 ${matches.length} 条已收录讨论发布或更新。`,
    events,
    scope: `按北京时间自然日汇总收录记录。点击讨论可查看发布时间、最近活动和原文。${capture}`,
  };
}
