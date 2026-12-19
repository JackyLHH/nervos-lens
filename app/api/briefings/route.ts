import archivedBriefings from "../../../data/discussion-summary.json";
import { archiveFileUrl, briefingArchive } from "../../../lib/briefing-archive";
import { briefingReportingDay, isDailyBriefingDate, isRetainedBriefingDate } from "../../../lib/daily-briefing-date";
import { dailyBriefingMarkdown } from "../../../lib/discussion-summary-markdown";
import { readDiscussionSummaryArchive } from "../../../lib/discussion-summary";

const cacheHeaders = { "Cache-Control": "no-store" };
const issues = readDiscussionSummaryArchive(archivedBriefings);

function downloadError(message: string, status: number) {
  return new Response(message, {
    status, headers: { ...cacheHeaders, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const [day, ...duplicates] = params.getAll("day");
  if (!day || duplicates.length > 0 || !isDailyBriefingDate(day)) {
    return downloadError("Enter a single briefing date in YYYY-MM-DD format.", 400);
  }

  const now = Date.now();
  const archive = briefingArchive(issues.filter(issue => isRetainedBriefingDate(issue.windowEnd.slice(0, 10), now)));
  const moved = archive.externalDay(day);
  if (moved) {
    return new Response(null, { status: 307, headers: { ...cacheHeaders, Location: archiveFileUrl(moved, "md") } });
  }
  const issue = archive.local.get(day);
  if (!issue) return downloadError("This briefing is unavailable.", 404);

  const home = params.get("edition") === "home" && issue === archive.recent[0];
  const filename = (home ? "Nervos-Today-" : "daily-briefing-") + briefingReportingDay(issue) + ".md";
  return new Response(dailyBriefingMarkdown(issue, home), {
    headers: {
      ...cacheHeaders,
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
