import Image from "next/image";
import { useEffect } from "react";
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
const archiveTitle = "Daily Briefing Archive";
const coverVersions: Record<string, string> = JSON.parse(process.env.EDITION_COVERS ?? "{}");

function archiveCover(issue: PublishedDiscussionSummary) {
  const { jpg } = editionFiles(issue, false);
  return coverVersions[jpg] ? `${jpg}?v=${coverVersions[jpg]}` : jpg;
}

export function DailyDigest({ issues, day }: DailyDigestProps) {
  const selectedDay = isDailyBriefingDate(day) ? day : null;
  const issue = selectedDay ? issues.find(({ windowEnd }) => windowEnd.slice(0, 10) === selectedDay) : undefined;
  const files = issue ? editionFiles(issue, false) : null;
  const pageTitle = day === null ? archiveTitle : files ? `${formatBriefingDate(files.day)} Daily Briefing` : "Daily Briefing";
  useEffect(() => {
    const originalTitle = document.title;
    document.title = pageTitle;
    return () => { document.title = originalTitle; };
  }, [pageTitle]);

  if (day === null) {
    const availableDays = issues.map((issue) => ({
      routeDay: issue.windowEnd.slice(0, 10),
      reportingDay: briefingReportingDay(issue),
      cover: archiveCover(issue),
    })).sort((first, second) => second.reportingDay.localeCompare(first.reportingDay));

    return (
      <div className="digest-page digest-archive today-overview">
        <header className="digest-header">
          <h1>{archiveTitle}</h1>
          <span className="archive-count">{availableDays.length} {availableDays.length === 1 ? "issue" : "issues"}</span>
        </header>
        {availableDays.length > 0 ? (
          <ul className="digest-issues" aria-label="Published briefings" role="list">
            {availableDays.map(({ routeDay, reportingDay, cover }) => (
              <li key={routeDay}>
                <a href={`${archiveHref}&day=${routeDay}`} target="_blank" rel="noopener noreferrer">
                  <span className="digest-cover">
                    <Image src={cover} fill alt=""
                      sizes="(max-width: 429px) 44vw, (max-width: 555px) 30vw, (max-width: 685px) 22vw, (max-width: 809px) 18vw, (max-width: 989px) 15vw, (max-width: 1720px) 11vw, 190px" />
                  </span>
                  <span className="digest-issue-title">
                    <time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time>
                    <span aria-hidden="true">↗</span>
                  </span>
                  <span className="sr-only">Open briefing in a new tab</span>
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

  return (
    <div className="digest-page today-overview">
      <header className="digest-header issue-actions">
        <a className="digest-back" href={archiveHref}><span aria-hidden="true">←</span> Back to Archive</a>
        <h1>{files ? <><time dateTime={files.day}>{formatBriefingDate(files.day)}</time> Daily Briefing</> : "Daily Briefing"}</h1>
        {files && (
          <a className="digest-download" href={files.markdown} download={`daily-briefing-${files.day}.md`}>
            Download Markdown <span aria-hidden="true">↓</span>
          </a>
        )}
      </header>

      {issue && files ? (
        <TodayContent publishedSummary={issue} reportingDay={files.day} issues={issues} />
      ) : (
        <p className="digest-unavailable" role="status">
          {selectedDay ? <>No briefing is available for <time dateTime={selectedDay}>{formatBriefingDate(selectedDay)}</time>.</>
            : "The briefing date is invalid."}
        </p>
      )}
    </div>
  );
}
