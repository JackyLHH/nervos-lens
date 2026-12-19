import { telegramDailySummaries, telegramSummaryUpdatedAt } from "../data/telegram-daily-summaries";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import { discussionSummaryArchiveDays, discussionSummaryCategories } from "./discussion-summary-categories";
import { discussionDayMs } from "./discussion-window";

export type TelegramDailySummary = (typeof telegramDailySummaries)[number];

// Count complete calendar dates, including gaps, rather than the number of files.
const telegramEnd = Math.floor(Date.parse(telegramSummaryUpdatedAt) / discussionDayMs) * discussionDayMs;
export const telegramSummaries = telegramDailySummaries
  .filter(({ date }) => {
    const start = Date.parse(date);
    return start >= telegramEnd - discussionSummaryArchiveDays * discussionDayMs && start < telegramEnd;
  })
  .sort((first, second) => second.date.localeCompare(first.date));

const generatedTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function formatSummaryGeneratedTime(generatedAt: string) {
  return generatedTimeFormat.format(Date.parse(generatedAt));
}

export function getTodayContent(summary: PublishedDiscussionSummary | null, reportingDay?: string) {
  const day = reportingDay ?? summary?.windowStart.slice(0, 10);
  const telegram = telegramSummaries.find(({ date }) => date === day);
  return { summary, telegram: telegram ?? null };
}

export function briefingHighlightGroups(summary: PublishedDiscussionSummary) {
  return discussionSummaryCategories.map((category) => ({
    category,
    highlights: summary.highlights.filter((item) => item.category === category),
  })).filter(({ highlights }) => highlights.length > 0);
}
