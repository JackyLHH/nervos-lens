import type { PublishedDiscussionSummary } from "./discussion-summary";
import type { TelegramDailySummary } from "./today-content";

// References point into the same day's already published material.
type TopicSources = { name: string; sources: string[]; comparison?: string };
type FollowUp = {
  id: string;
  question: string;
  status: "open" | "updated" | "responded" | "resolved";
  sources: string[];
};
type ProjectFeedback = { project: string; stance: "positive" | "negative"; sources: string[] };
export type DiscussionNotes = { topics: TopicSources[]; followUps: FollowUp[]; projectFeedback?: ProjectFeedback[] };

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

// FNV-1a over the public paragraph gives Node and the reader the same content
// key. Moving a paragraph preserves it. Editing it invalidates old references.
export function telegramRef(text: string) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return "telegram:" + hash.toString(16).padStart(16, "0");
}

// Supply the set of published paragraphs for new notes. An archive can outlive
// a corrected or withdrawn paragraph, so readers resolve each reference below.
export function isDiscussionNotes(value: unknown, urls: Set<string>, telegramRefs?: Set<string>): value is DiscussionNotes {
  function validSources(refs: unknown): refs is string[] {
    return Array.isArray(refs) && refs.length > 0 && refs.length <= 12 && new Set(refs).size === refs.length
      && refs.every(ref => typeof ref === "string" && (urls.has(ref)
        || (/^telegram:[0-9a-f]{16}$/.test(ref) && (!telegramRefs || telegramRefs.has(ref)))));
  }
  // Only public briefing links can support a project-specific opinion. Keep
  // Telegram paragraph references limited to coverage and follow-ups.
  return (exact(value, ["topics", "followUps"]) || (
    exact(value, ["topics", "followUps", "projectFeedback"])
    && Array.isArray(value.projectFeedback) && value.projectFeedback.length <= 12
    && value.projectFeedback.every(entry => exact(entry, ["project", "stance", "sources"])
      && publicText(entry.project, 64) && (entry.stance === "positive" || entry.stance === "negative")
      && validSources(entry.sources) && entry.sources.every(url => urls.has(url)))
    && new Set(value.projectFeedback.map(entry => entry.project.toLowerCase() + ":" + entry.stance)).size === value.projectFeedback.length
  ))
    && Array.isArray(value.topics) && value.topics.length <= 10
    && value.topics.every(item => (exact(item, ["name", "sources"]) || exact(item, ["name", "sources", "comparison"]))
      && publicText(item.name, 64) && validSources(item.sources)
      && (!Object.hasOwn(item, "comparison") || (item.sources.length >= 2 && publicText(item.comparison, 240))))
    && new Set(value.topics.map(t => t.name.toLowerCase())).size === value.topics.length
    && Array.isArray(value.followUps) && value.followUps.length <= 5
    && value.followUps.every(item => exact(item, ["id", "question", "status", "sources"])
      && publicText(item.id, 64) && /^[a-z][a-z0-9-]*$/.test(item.id)
      && publicText(item.question, 160) && validSources(item.sources)
      && (item.status === "open" || item.status === "updated" || item.status === "responded" || item.status === "resolved"))
    && new Set(value.followUps.map(f => f.id)).size === value.followUps.length;
}

type Issue = Pick<PublishedDiscussionSummary, "windowStart" | "highlights" | "discussionNotes">;
type Telegram = Pick<TelegramDailySummary, "date" | "paragraphs">;
const dayMs = 86_400_000;

function discussionIndex(issues: readonly Issue[], telegram: readonly Telegram[], end: string) {
  const topics = new Map<string, TopicDay[]>();
  const threads = new Map<string, IssueThread>();
  const weekStart = new Date(Date.parse(end) - 6 * dayMs).toISOString().slice(0, 10);
  // The archive is newest first. Never let a response change an earlier edition.
  for (const issue of issues) {
    const date = issue.windowStart.slice(0, 10);
    const notes = issue.discussionNotes;
    if (!notes || date > end) continue;
    const bySource = new Map<string, DiscussionStory[]>();
    for (const { detail, urls } of issue.highlights) {
      const story = { detail, urls };
      for (const url of urls) {
        const entries = bySource.get(url) ?? [];
        entries.push(story);
        bySource.set(url, entries);
      }
    }
    for (const detail of telegram.find(day => day.date === date)?.paragraphs ?? []) {
      bySource.set(telegramRef(detail), [{ detail, urls: [] }]);
    }
    // Two URLs can cite the same highlight and one URL can support several.
    const resolve = (refs: string[]) => [...new Set(refs.flatMap(ref => bySource.get(ref) ?? []))];

    if (date >= weekStart) {
      for (const { name, sources, comparison } of notes.topics) {
        const stories = resolve(sources);
        if (!stories.length) continue;
        const key = name.toLowerCase();
        const days = topics.get(key) ?? [];
        days.push({ date, comparison: sources.every(ref => bySource.has(ref)) ? comparison : undefined, stories });
        topics.set(key, days);
      }
    }
    for (const { id, status, question, sources } of notes.followUps) {
      const entries = resolve(sources);
      if (!entries.length) continue;
      const thread: IssueThread = threads.get(id) ?? { id, question, updates: [] };
      thread.updates.push({ date, status, stories: entries });
      threads.set(id, thread);
    }
  }

  return { topics, threads: [...threads.values()], weekStart };
}

export function discussionContext(issues: readonly Issue[], telegram: readonly Telegram[], end: string) {
  const { topics, threads, weekStart } = discussionIndex(issues, telegram, end);
  return {
    forTopic: (name: string, start: string) => (topics.get(name.toLowerCase()) ?? []).filter(day => day.date >= start),
    // The first occurrence of each ID is its newest update. Keep editorial
    // order within each day and fill vacant slots from the previous six days.
    threads: threads.filter(thread => thread.updates[0].date >= weekStart).slice(0, 2),
  };
}

export type DiscussionContext = ReturnType<typeof discussionContext>;

// These are UTC reporting dates with retained evidence, not estimates of
// when an event occurred. A resolution need not have a separate response.
export function questionDates(thread: IssueThread) {
  const oldestFirst = thread.updates.slice().reverse();
  return {
    first: oldestFirst[0].date,
    response: oldestFirst.find(update => update.status === "responded")?.date,
    resolution: oldestFirst.find(update => update.status === "resolved")?.date,
  };
}

export function questionHistory(issues: readonly Issue[], telegram: readonly Telegram[], end: string, days: number) {
  const start = Date.parse(end) - (days - 1) * dayMs;
  const archive = issues.filter(issue => Date.parse(issue.windowStart) >= start);
  const { threads } = discussionIndex(archive, telegram, end);
  return threads.map(thread => ({
    thread,
    status: thread.updates[0].status,
    daysSinceUpdate: (Date.parse(end) - Date.parse(thread.updates[0].date)) / dayMs,
  }));
}
