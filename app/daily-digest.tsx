import { publishedDiscussionEvents } from "../lib/briefing";
import { briefingReportingDay, formatBriefingDate, isDailyBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { DiscussionHighlights, PublishedSummary } from "./today";
import "./daily-digest.css";

type DailyDigestProps = {
  issues: readonly PublishedDiscussionSummary[];
  day: string | null;
  onOpenEvent: (id: string, day: string) => void;
};

const archiveHref = "/?view=digest";

export function DailyDigest({ issues, day, onOpenEvent }: DailyDigestProps) {
  if (day === null) {
    const availableDays = issues.map((issue) => ({
      routeDay: issue.windowEnd.slice(0, 10),
      reportingDay: briefingReportingDay(issue),
    })).sort((first, second) => second.reportingDay.localeCompare(first.reportingDay));

    return (
      <div className="digest-page digest-archive today-overview">
        <header className="digest-header">
          <h1>Daily Briefing</h1>
        </header>
        {availableDays.length > 0 ? (
          <ul className="digest-issues" aria-label="Published briefings" role="list">
            {availableDays.map(({ routeDay, reportingDay }) => (
              <li key={routeDay}>
                <a href={`${archiveHref}&day=${routeDay}`} target="_blank" rel="noopener noreferrer">
                  <span><time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time> Daily Briefing</span>
                  <span aria-hidden="true">↗</span>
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
      <header className="digest-header">
        <a className="digest-back" href={archiveHref}><span aria-hidden="true">←</span> Back to Daily Briefing</a>
        <h1>{reportingDay ? <><time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time> Daily Briefing</> : "Daily Briefing"}</h1>
        {reportingDay && selectedDay && (
          <a className="digest-download" href={`/api/briefings?day=${selectedDay}`} download={`daily-briefing-${reportingDay}.md`}>
            Download Markdown
          </a>
        )}
      </header>

      {issue && selectedDay ? (
        <>
          <PublishedSummary summary={issue} />
          <DiscussionHighlights
            highlights={publishedDiscussionEvents(issue.featuredDiscussions, issue.windowEnd)}
            onOpenEvent={(id) => onOpenEvent(id, selectedDay)}
            showEmpty
          />
        </>
      ) : (
        <p className="digest-unavailable" role="status">
          {selectedDay ? <>No briefing is available for <time dateTime={selectedDay}>{formatBriefingDate(selectedDay)}</time>.</>
            : "The briefing date is invalid."}
        </p>
      )}
    </div>
  );
}
