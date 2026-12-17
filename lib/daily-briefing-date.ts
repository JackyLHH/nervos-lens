import { discussionSummaryArchiveDays } from "./discussion-summary-categories";
import { discussionDayMs } from "./discussion-window";

const utcDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
});

export function isDailyBriefingDate(day: string | null): day is string {
  if (day === null || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const timestamp = Date.parse(day);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === day;
}

export function formatBriefingDate(day: string) {
  return utcDate.format(Date.parse(day));
}

export function briefingReportingDay(issue: { windowStart: string }) {
  return issue.windowStart.slice(0, 10);
}

export function isRetainedBriefingDate(day: string, now: number) {
  if (!isDailyBriefingDate(day)) return false;
  const today = Math.floor(now / discussionDayMs) * discussionDayMs;
  const timestamp = Date.parse(day);
  return timestamp <= today && timestamp > today - discussionSummaryArchiveDays * discussionDayMs;
}
