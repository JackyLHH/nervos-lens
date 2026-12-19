import type { PublishedDiscussionSummary } from "./discussion-summary";

// The reporting scope changed to three Telegram groups on this UTC day.
export const analysisStart = "2026-12-18";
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
  for (let day = Math.max(first, latest - 29 * dayMs); day <= latest; day += dayMs) {
    const issue = byDay.get(day);
    const today = issue?.sentiment?.today;
    // Use the preceding calendar day, even at the edge of the chart. Never
    // substitute the last nonempty edition or the seven-day popularity trend.
    const previous = byDay.get(day - dayMs)?.sentiment?.today;
    const priorTopics = previous?.sample ? previous.topics : [];
    const topics = (today?.topics ?? []).map(({ name }, i) => {
      const key = topicKey(name);
      const index = priorTopics.findIndex(topic => topicKey(topic.name) === key);
      return { name, rank: i + 1, previousRank: index === -1 ? null : index + 1 };
    });
    days.push({
      date: new Date(day).toISOString().slice(0, 10),
      issueDay: issue?.windowEnd.slice(0, 10) ?? null,
      mood: today?.mood ?? null,
      topics,
      previousAvailable: priorTopics.length > 0,
      sample: today?.sample ?? null,
      sources: today?.sources ?? [],
      partial: issue?.sentiment?.partial ?? true,
    });
  }
  return days;
}
