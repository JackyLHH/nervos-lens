import type { PublishedDiscussionSummary } from "./discussion-summary";
import type { TelegramDailySummary } from "./today-content";

// References point into the same day's already published material. A Telegram
// reference is a one-based paragraph number in the anonymous public summary.
type TopicSources = { name: string; sources: string[]; comparison?: string };
type FollowUp = {
  id: string;
  question: string;
  status: "open" | "responded" | "resolved";
  sources: string[];
};
export type DiscussionNotes = { topics: TopicSources[]; followUps: FollowUp[] };

type DiscussionStory = { detail: string; urls: string[] };
type Coverage = { date: string; stories: DiscussionStory[] };
export type TopicDay = Coverage & { comparison?: string };
export type IssueThread = {
  id: string;
  question: string;
  updates: (Coverage & { status: FollowUp["status"] })[];
};

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function publicText(value: unknown, limit: number): value is string {
  return typeof value === "string" && !!value && value.trim() === value && value.length <= limit
    && !/[<>@\p{Cc}\p{Cf}]|:\/\/|\b(?:www\.|t\.me\/)|\d{10}/iu.test(value);
}

export function isDiscussionNotes(value: unknown, urls: Set<string>, paragraphs: number): value is DiscussionNotes {
  function validSources(refs: unknown): refs is string[] {
    return Array.isArray(refs) && refs.length > 0 && refs.length <= 12 && new Set(refs).size === refs.length
      && refs.every(ref => typeof ref === "string" && (urls.has(ref)
        || (/^telegram:[1-9]\d*$/.test(ref) && Number(ref.slice(9)) <= paragraphs)));
  }
  return exact(value, ["topics", "followUps"])
    && Array.isArray(value.topics) && value.topics.length <= 10
    && value.topics.every(item => (exact(item, ["name", "sources"]) || exact(item, ["name", "sources", "comparison"]))
      && publicText(item.name, 64) && validSources(item.sources)
      && (!Object.hasOwn(item, "comparison") || (item.sources.length >= 2 && publicText(item.comparison, 240))))
    && new Set(value.topics.map(t => t.name.toLowerCase())).size === value.topics.length
    && Array.isArray(value.followUps) && value.followUps.length <= 5
    && value.followUps.every(item => exact(item, ["id", "question", "status", "sources"])
      && typeof item.id === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(item.id)
      && publicText(item.question, 160) && validSources(item.sources)
      && (item.status === "open" || item.status === "responded" || item.status === "resolved"))
    && new Set(value.followUps.map(f => f.id)).size === value.followUps.length;
}

type Issue = Pick<PublishedDiscussionSummary, "windowStart" | "highlights" | "discussionNotes">;
type Telegram = Pick<TelegramDailySummary, "date" | "paragraphs">;

export function discussionContext(issues: readonly Issue[], telegram: readonly Telegram[], end: string) {
  const topics = new Map<string, TopicDay[]>();
  const threads = new Map<string, IssueThread>();
  const weekStart = new Date(Date.parse(end) - 6 * 86400000).toISOString().slice(0, 10);
  // The archive is newest first. Never let a response change an earlier edition.
  for (const issue of issues) {
    const date = issue.windowStart.slice(0, 10);
    const notes = issue.discussionNotes;
    if (!notes || date > end) continue;
    const bySource = new Map<string, DiscussionStory>();
    for (const { detail, urls } of issue.highlights) {
      const story = { detail, urls };
      for (const url of urls) bySource.set(url, story);
    }
    telegram.find(day => day.date === date)?.paragraphs.forEach((detail, i) =>
      bySource.set("telegram:" + (i + 1), { detail, urls: [] }));
    const resolve = (refs: string[]) => [...new Set(refs.map(ref => bySource.get(ref))
      .filter((story): story is DiscussionStory => !!story))];

    if (date >= weekStart) {
      for (const { name, sources, comparison } of notes.topics) {
        const stories = resolve(sources);
        if (!stories.length) continue;
        const key = name.toLowerCase();
        const days = topics.get(key) ?? [];
        days.push({ date, comparison, stories });
        topics.set(key, days);
      }
    }
    for (const { id, status, question, sources } of notes.followUps) {
      if (date < weekStart && !threads.has(id)) continue;
      const entries = resolve(sources);
      if (!entries.length) continue;
      const thread: IssueThread = threads.get(id) ?? { id, question, updates: [] };
      thread.updates.push({ date, status, stories: entries });
      threads.set(id, thread);
    }
  }

  return {
    forTopic: (name: string, start: string) => (topics.get(name.toLowerCase()) ?? []).filter(day => day.date >= start),
    threads: [...threads.values()].slice(0, 5),
  };
}

export type DiscussionContext = ReturnType<typeof discussionContext>;
