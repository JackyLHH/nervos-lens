import { renderToStaticMarkup } from "react-dom/server";
import { editionLead, TodayContent } from "../app/today";
import archive from "../data/discussion-summary.json";
import { briefingReportingDay, isRetainedBriefingDate } from "../lib/daily-briefing-date";
import { readDiscussionSummaryArchive } from "../lib/discussion-summary";
import { editionFiles } from "../lib/edition";

export function editions(now: number) {
  const issues = readDiscussionSummaryArchive(archive).filter(
    issue => isRetainedBriefingDate(issue.windowEnd.slice(0, 10), now),
  );
  return issues.flatMap((issue, index) => {
    const day = briefingReportingDay(issue);
    const lead = editionLead(issue);
    const archiveFiles = editionFiles(issue, false);
    const homeFiles = editionFiles(issue, true);
    const variants = index === 0 && archiveFiles.pdf !== homeFiles.pdf ? [false, true] : [false];
    return variants.map(home => ({
      files: home ? homeFiles : archiveFiles,
      print: index === 0 && (home || archiveFiles.jpg === homeFiles.jpg) ? homeFiles.print : null,
      artworkLead: home || !lead ? undefined : { headline: lead.headline, detail: lead.item.detail },
      markup: renderToStaticMarkup(
        <div className="today-overview">
          <TodayContent publishedSummary={issue} reportingDay={home ? undefined : day} />
        </div>,
      ),
    }));
  });
}
