import published from "../data/weekly/published";
import type { SentimentWindow } from "./community-sentiment";
import type { WeeklyDeveloperActivity } from "./developer-activity";
import type { TopicDay } from "./discussion-notes";
import type { DigestLayout } from "./digest-layout";
import { isDiscussionSummaryCategory } from "./discussion-summary-categories";
import { previousMarketDay } from "./market-change";
import type { EditionFiles, editionFigures } from "./edition";

type Story = { detail: string; urls: string[]; sourceLabels?: string[] };
type Period = { start: string; end: string };
export type WeeklyEditorial = Period & {
  lead: Story & { headline: string; category: string; alt: string };
  highlights: (Story & { category: string })[];
  telegram: string[];
  weekAhead: Period & { items: (Story & { scheduledFor: string | null })[] };
  number: number; coverage: string; generatedAt: string;
};
export type WeeklyRecord = WeeklyEditorial & {
  metrics: { days: { messages: number }[]; participants: number; sentiment: SentimentWindow };
  marketFigures: ReturnType<typeof editionFigures>;
  developerActivity: WeeklyDeveloperActivity;
  topicDays: Record<string, TopicDay[]>;
  layout?: DigestLayout; thumbnail: string;
};

const range = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
});
function formatPeriod({ start, end }: Period) {
  return range.formatRange(new Date(start), new Date(end)).replace(/\s*–\s*/, "–");
}
const eventDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

export function weeklyFilesFor(issue: Period): EditionFiles {
  const day = issue.end;
  const name = "Nervos-Weekly-" + day;
  const path = "/weekly/" + name;
  return {
    day, name, home: true, label: "Nervos Weekly · " + formatPeriod(issue),
    pdf: path + ".pdf", jpg: path + ".jpg", print: path + "-print.jpg",
    markdown: path + ".md", permalink: "/?edition=weekly&week=" + day,
  };
}

// Both views and all downloads use the frozen issue, even after the daily data expires.
export function weeklyReader(record: WeeklyRecord) {
  const { start, end, metrics, weekAhead } = record;
  const { days, participants, sentiment } = metrics;
  if (start !== sentiment.start || end !== sentiment.end || days.length !== 7) {
    throw new Error("The weekly briefing and its source window do not match.");
  }
  return {
    ...record, activity: record.developerActivity, participants, sentiment,
    messages: days.reduce((sum, day) => sum + day.messages, 0),
    dateline: { period: formatPeriod(record), comparisonDay: previousMarketDay(start) },
    highlights: record.highlights.map(item => {
      if (!isDiscussionSummaryCategory(item.category)) throw new Error("Unknown editorial category");
      return { ...item, category: item.category };
    }),
    weekAhead: {
      period: formatPeriod(weekAhead),
      items: weekAhead.items.map(item => {
        const date = item.scheduledFor;
        if (!date) return item;
        const time = date.includes("T") ? ", " + date.slice(11, 16) + " UTC" : "";
        return { ...item, detail: eventDate.format(new Date(date)) + time + " · " + item.detail };
      }),
    },
  };
}
export const weeklyIssues = (published as WeeklyRecord[]).map(weeklyReader);
