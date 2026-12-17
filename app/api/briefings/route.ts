import archivedBriefings from "../../../data/discussion-summary.json";
import { briefingReportingDay, isDailyBriefingDate, isRetainedBriefingDate } from "../../../lib/daily-briefing-date";
import { discussionSummaryMarkdown } from "../../../lib/discussion-summary-markdown";
import { readDiscussionSummaryArchive } from "../../../lib/discussion-summary";

const cacheHeaders = { "Cache-Control": "no-store" };
const issues = readDiscussionSummaryArchive(archivedBriefings);

function downloadError(message: string, status: number) {
  return new Response(message, {
    status, headers: { ...cacheHeaders, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function GET(request: Request) {
  const [day, ...duplicates] = new URL(request.url).searchParams.getAll("day");
  if (!day || duplicates.length > 0 || !isDailyBriefingDate(day)) {
    return downloadError("Enter a single briefing date in YYYY-MM-DD format.", 400);
  }

  if (!isRetainedBriefingDate(day, Date.now())) return downloadError("This briefing is unavailable.", 404);
  const issue = issues.find(({ windowEnd }) => windowEnd.slice(0, 10) === day);
  if (!issue) return downloadError("This briefing is unavailable.", 404);

  return new Response(discussionSummaryMarkdown(issue), {
    headers: {
      ...cacheHeaders,
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="daily-briefing-${briefingReportingDay(issue)}.md"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
