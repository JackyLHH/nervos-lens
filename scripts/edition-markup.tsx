import { renderToStaticMarkup } from "react-dom/server";
import { editionLead, TodayContent } from "../app/today";
import archive from "../data/discussion-summary.json";
import { briefingReportingDay, isRetainedBriefingDate } from "../lib/daily-briefing-date";
import { readDiscussionSummaryArchive, type PublishedDiscussionSummary } from "../lib/discussion-summary";
import { editionFigures, editionFiles, editionMarket } from "../lib/edition";
import { siteOrigin } from "../lib/site-origins";
import { compactWatchCount } from "../lib/watch-layout";
import { discussionContext } from "../lib/discussion-notes";
import { getTodayContent, telegramSummaries } from "../lib/today-content";
import { siteArchiveIssues } from "../lib/briefing-archive";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import type { DigestLayout } from "../lib/digest-layout";

function briefingJson(issue: PublishedDiscussionSummary) {
  const files = editionFiles(issue, false);
  const lead = editionLead(issue);
  const { telegram } = getTodayContent(issue, files.day);
  return {
    publication: "Nervos Lens",
    reportingDate: files.day,
    windowStart: issue.windowStart,
    windowEnd: issue.windowEnd,
    generatedAt: issue.generatedAt,
    url: siteOrigin + files.permalink,
    sources: issue.sources,
    market: editionMarket(files.day),
    topStory: lead ? { headline: lead.headline, ...lead.item } : null,
    highlights: issue.highlights.filter(item => item !== lead?.item),
    sentiment: issue.sentiment ?? null,
    telegram,
    downloads: {
      markdown: siteOrigin + files.markdown,
      pdf: siteOrigin + files.pdf,
      jpg: siteOrigin + files.jpg,
    },
  };
}

export function editions(now: number, activity?: DeveloperActivitySnapshot) {
  // Older issues can still supply a recent update to the oldest cover.
  const history = readDiscussionSummaryArchive(archive).filter(
    issue => isRetainedBriefingDate(issue.windowEnd.slice(0, 10), now),
  );
  const issues = siteArchiveIssues(history);
  const entries = issues.flatMap((issue, index) => {
    const day = briefingReportingDay(issue);
    const lead = editionLead(issue);
    const archiveFiles = editionFiles(issue, false);
    const homeFiles = editionFiles(issue, true);
    const watch = discussionContext(history, telegramSummaries, day).threads;
    const variants = index === 0 ? [false, true] : [false];
    return variants.map(home => ({
      files: home ? homeFiles : archiveFiles,
      print: home ? homeFiles.print : null,
      watchCount: watch.length,
      artwork: lead?.plate.src,
      json: home ? null : briefingJson(issue),
      archiveInput: home ? null : {
        ...getTodayContent(issue, day), figures: editionFigures(day),
        watch: watch.slice(0, compactWatchCount).map(({ question, updates: [latest] }) => [question, latest.date, latest.status]),
      },
      artworkLead: home || !lead ? undefined : { headline: lead.headline, detail: lead.item.detail },
      markup: (digestLayout?: DigestLayout) => renderToStaticMarkup(
        <div className="today-overview">
          <TodayContent publishedSummary={issue} printWatch={watch} reportingDay={home ? undefined : day}
            activity={home ? activity : undefined} digestLayout={digestLayout} />
        </div>,
      ),
    }));
  });
  return { entries, latest: issues.length ? briefingJson(issues[0]) : null };
}
