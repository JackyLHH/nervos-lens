import { telegramDailySummaries } from "../data/telegram-daily-summaries";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import { discussionSummaryCategories } from "./discussion-summary-categories";

export type TelegramDailySummary = (typeof telegramDailySummaries)[number];

export const telegramSummaries = [...telegramDailySummaries]
  .sort((first, second) => second.date.localeCompare(first.date));

const generatedTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function formatSummaryGeneratedTime(generatedAt: string) {
  return generatedTimeFormat.format(Date.parse(generatedAt));
}

export function getTodayContent(summary: PublishedDiscussionSummary | null, reportingDay?: string) {
  const telegram = reportingDay === undefined
    ? telegramSummaries[0]
    : telegramSummaries.find(({ date }) => date === reportingDay);
  return { summary, telegram: telegram ?? null };
}

export function briefingHighlightGroups(summary: PublishedDiscussionSummary) {
  return discussionSummaryCategories.map((category) => ({
    category,
    highlights: summary.highlights.filter((item) => item.category === category),
  })).filter(({ highlights }) => highlights.length > 0);
}
