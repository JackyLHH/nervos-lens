import type { PublishedDiscussionSummary } from "./discussion-summary";

// The reporting scope changed to three Telegram groups on this UTC day.
export const analysisStart = "2026-12-18";
export const analysisWindowDays = 60;
export type AnalysisWindow = 7 | 30 | typeof analysisWindowDays;
const dayMs = 86_400_000;

export type AnalysisDay = {
  date: string;
  issueDay: string | null;
  mood: { positive: number; neutral: number; negative: number } | null;
  topics: { name: string; rank: number; previousRank: number | null }[];
  previousAvailable: boolean;
  sample: number | null;
  sources: string[];
  partial: boolean;
};

const topicKey = (name: string) => name.toLowerCase().replace(/\s+/g, "");

function dayEntry(date: string, issue?: PublishedDiscussionSummary, prior?: PublishedDiscussionSummary): AnalysisDay {
  const today = issue?.sentiment?.today;
  const previous = prior?.sentiment?.today;
  const priorTopics = previous?.sample ? previous.topics : [];
  const topics = (today?.topics ?? []).map(({ name }, i) => {
    const key = topicKey(name);
    const index = priorTopics.findIndex(topic => topicKey(topic.name) === key);
    return { name, rank: i + 1, previousRank: index === -1 ? null : index + 1 };
  });
  return {
    date,
    issueDay: issue?.windowEnd.slice(0, 10) ?? null,
    mood: today?.mood ?? null,
    topics,
    previousAvailable: priorTopics.length > 0,
    sample: today?.sample ?? null,
    sources: today?.sources ?? [],
    partial: issue?.sentiment?.partial ?? true,
  };
}

// Point-in-time reading can include older editions. Keep their different
// Telegram coverage out of the comparable series and day-over-day rankings.
export function snapshotForDate(date: string, history: readonly AnalysisDay[], issues: readonly PublishedDiscussionSummary[]) {
  return history.find(day => day.date === date)
    ?? dayEntry(date, issues.find(issue => issue.windowStart.slice(0, 10) === date));
}

export function analysisDays(issues: readonly PublishedDiscussionSummary[]): AnalysisDay[] {
  const byDay = new Map<number, PublishedDiscussionSummary>();
  const first = Date.parse(analysisStart);
  let latest = -Infinity;
  for (const issue of issues) {
    const start = Date.parse(issue.windowStart);
    if (!Number.isFinite(start) || start < first || byDay.has(start)) continue;
    byDay.set(start, issue);
    latest = Math.max(latest, start);
  }

  const days: AnalysisDay[] = [];
  for (let day = Math.max(first, latest - (analysisWindowDays - 1) * dayMs); day <= latest; day += dayMs) {
    const date = new Date(day).toISOString().slice(0, 10);
    days.push(dayEntry(date, byDay.get(day), byDay.get(day - dayMs)));
  }
  return days;
}

export function reportingDates(end: string, count: AnalysisWindow) {
  const last = Date.parse(end);
  return Array.from({ length: count }, (_, i) => new Date(last - (count - i - 1) * dayMs).toISOString().slice(0, 10));
}

// Keep missing editions distinct from published days with no stories. One
// editorial entry is one story even when it cites multiple platforms.
export function editionBreakdown(issues: readonly PublishedDiscussionSummary[], dates: readonly string[]) {
  const byDate = new Map(issues.map(issue => [issue.windowStart.slice(0, 10), issue]));
  return dates.map(date => {
    const issue = byDate.get(date);
    const stories = issue?.highlights;
    const categorized = stories?.every(story => Boolean(story.category));
    return { date, stories: categorized ? stories! : null, issueDay: issue?.windowEnd.slice(0, 10) };
  });
}

export function priceSeries(dates: readonly string[], history: readonly AnalysisDay[],
  quote: (date: string) => { closeUsd: number | null } | null) {
  const byDate = new Map(history.map(d => [d.date, d]));
  return dates.map(date => {
    const close = quote(date)?.closeUsd;
    const day = byDate.get(date);
    return {
      date, close: close && Number.isFinite(close) && close > 0 ? close : null,
      balance: day?.mood ? day.mood.positive - day.mood.negative : null,
      partial: !!day?.partial,
    };
  });
}
