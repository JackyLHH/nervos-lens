import type { SourceId, Topic, TalkReply } from "./briefing";
import type { AnalysisWindow } from "./analysis";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import type { TelegramDailySummary } from "./today-content";

export const activitySources = ["x", "nervos-talk", "reddit", "telegram"] as const;
export type ActivityDay = {
  date: string;
  snapshot?: PublishedDiscussionSummary["dailyActivity"];
  counts: Record<SourceId, number | null>;
  topics: number;
  replies: number;
  participants: number | null;
  estimated: boolean;
  redditSearchZero?: boolean;
};

const dayMs = 86_400_000;
function dayOf(timestamp: string) {
  const t = Date.parse(timestamp);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

function dates(end: string, days: AnalysisWindow) {
  return Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(end) - (days - 1 - i) * dayMs).toISOString().slice(0, 10));
}

// The activity feed can include parents older than the retention window.
// Count each newly published post by its own timestamp, never by the bump
// time on its topic or by the lifetime reply count.
function walkTalk(items: readonly Topic[], visit: (topic: Topic, reply: TalkReply, date: string, opened: string) => void) {
  const seen = new Set<number>();
  for (const topic of items) {
    if (topic.source !== "nervos-talk") continue;
    const opened = dayOf(topic.publishedAt);
    if (!opened) continue;
    for (const reply of topic.talkReplies ?? []) {
      const date = dayOf(reply.publishedAt);
      if (!date || date < opened || reply.postNumber <= 1 || seen.has(reply.id)) continue;
      seen.add(reply.id);
      visit(topic, reply, date, opened);
    }
  }
}

export function activityDays(items: readonly Topic[], telegram: readonly TelegramDailySummary[], end: string, days: AnalysisWindow,
  issues: readonly PublishedDiscussionSummary[] = [], currentReddit = false, redditSearchedDays: readonly string[] = []) {
  const rows: ActivityDay[] = dates(end, days).map(date => ({
    date, counts: { x: null, "nervos-talk": null, reddit: null, telegram: null },
    topics: 0, replies: 0, participants: null, estimated: false,
  }));
  const calendar = new Map(rows.map(row => [row.date, row]));
  const seen = new Set<string>();
  for (const item of items) {
    const date = dayOf(item.publishedAt);
    const row = date && calendar.get(date);
    const source = item.source;
    const id = source + ":" + item.id;
    if (!row || source === "telegram" || seen.has(id)) continue;
    seen.add(id);
    row.counts[source] = (row.counts[source] ?? 0) + 1;
    if (source === "nervos-talk") row.topics++;
    if (source === "reddit" && item.publishedAtEstimated) row.estimated = true;
  }
  walkTalk(items, (_, __, date) => {
    const row = calendar.get(date);
    if (!row) return;
    row.replies++;
    row.counts["nervos-talk"] = row.topics + row.replies;
  });
  // A rolling feed loses the earliest UTC day's posts one by one. Prefer
  // the full-day totals frozen at publication, even when a feed is offline.
  for (const { windowStart, dailyActivity: saved } of issues) {
    const row = calendar.get(windowStart.slice(0, 10));
    if (!row || !saved) continue;
    row.snapshot = saved;
    row.counts.x = saved.x;
    row.topics = saved.topics;
    row.replies = saved.replies;
    row.counts["nervos-talk"] = saved.repliesPartial && !saved.topics && !saved.replies
      ? null : saved.topics + saved.replies;
    // A later web review can add threads that were absent at publication.
    // Use the larger count rather than adding two overlapping snapshots.
    // A corrected estimate can *move* a thread between days. Trust a
    // current feed for that date except at the rolling retention boundary.
    if (currentReddit && saved.redditEstimated && row !== rows[0]) {
      row.counts.reddit ??= 0;
    } else if (saved.reddit !== null && (row.counts.reddit ?? 0) <= saved.reddit) {
      row.counts.reddit = saved.reddit;
      row.estimated = saved.redditEstimated;
    }
  }
  // A completed search can establish that we recorded no posts. It cannot
  // establish that nothing was published. Keep saved figures and late finds.
  for (const date of redditSearchedDays) {
    const row = calendar.get(date);
    if (!row || row === rows[0] || row.counts.reddit !== null) continue;
    row.counts.reddit = 0;
    row.redditSearchZero = true;
  }
  for (const summary of telegram) {
    const row = calendar.get(summary.date);
    if (!row) continue;
    row.counts.telegram = summary.messageCount;
    row.participants = summary.participantCount;
  }
  return rows;
}

export function dailyChange(current: ActivityDay, previous: ActivityDay | undefined, source: SourceId,
  scopeStart: string, partialTelegram: readonly string[]) {
  if (!previous || Date.parse(current.date) - Date.parse(previous.date) !== dayMs) return null;
  if (source === "nervos-talk" && (current.snapshot?.repliesPartial || previous.snapshot?.repliesPartial)) return null;
  if (source === "reddit" && (current.snapshot?.redditPartial || previous.snapshot?.redditPartial)) return null;
  if (source === "telegram" && (current.date === scopeStart || partialTelegram.includes(current.date)
    || partialTelegram.includes(previous.date))) return null;
  if (source === "reddit" && (current.estimated || previous.estimated
    || current.redditSearchZero || previous.redditSearchZero)) return null;
  const before = previous.counts[source], after = current.counts[source];
  return before && after !== null ? (after - before) / before : null;
}

// Subject cues come from the public reply excerpt alone. A topic title
// cannot turn a routine reply into an update or an author response.
function replyKind(text: string | null) {
  if (!text) return "Reply";
  if (/\?|\b(?:could you|can you|how do|why is|what is|please clarify)\b/i.test(text)) return "Question";
  if (/\b(?:correction|corrected|erratum|clarification|to clarify)\b/i.test(text)) return "Clarification";
  if (/\b(?:voting stage|passed the|paused?|reopen(?:ed)?|approved|rejected|decided|outcome|accept(?:ed|ance)? (?:of )?(?:the |this )?(?:revised )?grant)\b/i.test(text)) return "Governance";
  if (/\b(?:progress|update|milestone|implemented|shipped|launched|delivered|completed|released|published|deployed|fixed a|now live|went live)\b/i.test(text)) return "Update";
  return "Reply";
}

export function forumFollowUps(items: readonly Topic[], end: string, days: AnalysisWindow,
  issues: readonly PublishedDiscussionSummary[] = []) {
  const start = dates(end, days)[0];
  // A citation applies only to that reply on its own reporting date.
  const picked = new Map(issues.map(issue => [issue.windowStart.slice(0, 10),
    new Set(issue.highlights.flatMap(h => h.urls))]));
  const results: {
    picked: boolean; id: string; title: string; date: string; reply: TalkReply; kind: ReturnType<typeof replyKind>;
  }[] = [];
  walkTalk(items, ({ id, title }, reply, date, opened) => {
    if (date >= start && date <= end && date > opened) {
      results.push({ id, title, date, reply, picked: picked.get(date)?.has(reply.url) ?? false,
        kind: replyKind(reply.summary) });
    }
  });
  return results.sort((a, b) => Date.parse(b.reply.publishedAt) - Date.parse(a.reply.publishedAt) || b.reply.id - a.reply.id);
}
