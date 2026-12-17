import Image from "next/image";
import { briefingReportingDay, formatBriefingDate, isDailyBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { editionFiles } from "../lib/edition";
import { TodayContent } from "./today";
import "./daily-digest.css";

type DailyDigestProps = {
  issues: readonly PublishedDiscussionSummary[];
  day: string | null;
};

const archiveHref = "/?view=digest";
const coverVersions: Record<string, string> = JSON.parse(process.env.EDITION_COVERS ?? "{}");

function archiveCover(issue: PublishedDiscussionSummary) {
  const { jpg } = editionFiles(issue, false);
  return coverVersions[jpg] ? `${jpg}?v=${coverVersions[jpg]}` : jpg;
}

export function DailyDigest({ issues, day }: DailyDigestProps) {
  if (day === null) {
    const availableDays = issues.map((issue) => ({
      routeDay: issue.windowEnd.slice(0, 10),
      reportingDay: briefingReportingDay(issue),
      cover: archiveCover(issue),
    })).sort((first, second) => second.reportingDay.localeCompare(first.reportingDay));

    return (
      <div className="digest-page digest-archive today-overview">
        <header className="digest-header">
          <h1>Daily Briefing</h1>
          <span className="archive-count">Archive · {availableDays.length} {availableDays.length === 1 ? "issue" : "issues"}</span>
        </header>
        {availableDays.length > 0 ? (
          <ul className="digest-issues" aria-label="Published briefings" role="list">
            {availableDays.map(({ routeDay, reportingDay, cover }) => (
              <li key={routeDay}>
                <a href={`${archiveHref}&day=${routeDay}`} target="_blank" rel="noopener noreferrer">
                  <span className="digest-cover">
                    <Image src={cover} fill alt=""
                      sizes="(max-width: 590px) 90vw, (max-width: 800px) 43vw, (max-width: 1030px) 28vw, (max-width: 1720px) 20vw, 330px" />
                  </span>
                  <span className="digest-issue-title">
                    <time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time> Daily Briefing
                    <span aria-hidden="true">↗</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="digest-unavailable" role="status">No briefings have been published yet.</p>
        )}
      </div>
    );
  }

  const selectedDay = isDailyBriefingDate(day) ? day : null;
  const issue = selectedDay ? issues.find(({ windowEnd }) => windowEnd.slice(0, 10) === selectedDay) : undefined;
  const reportingDay = issue ? briefingReportingDay(issue) : null;

  return (
    <div className="digest-page today-overview">
      <header className="digest-header issue-actions">
        <a className="digest-back" href={archiveHref}><span aria-hidden="true">←</span> Back to archive</a>
        <h1>{reportingDay ? <><time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time> Daily Briefing</> : "Daily Briefing"}</h1>
        {reportingDay && selectedDay && (
          <a className="digest-download today-feed-button" href={`/api/briefings?day=${selectedDay}`} download={`daily-briefing-${reportingDay}.md`}>
            Download Markdown <span aria-hidden="true">↓</span>
          </a>
        )}
      </header>

      {issue && reportingDay ? (
        <TodayContent publishedSummary={issue} reportingDay={reportingDay} />
      ) : (
        <p className="digest-unavailable" role="status">
          {selectedDay ? <>No briefing is available for <time dateTime={selectedDay}>{formatBriefingDate(selectedDay)}</time>.</>
            : "The briefing date is invalid."}
        </p>
      )}
    </div>
  );
}
