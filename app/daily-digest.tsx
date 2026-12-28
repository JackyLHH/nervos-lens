import Image from "next/image";
import { useEffect, useState } from "react";
import { archiveFolderUrl, briefingArchive, fullArchiveUrl } from "../lib/briefing-archive";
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
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" });
const archiveTitle = "Daily Briefing Archive";
const coverVersions: Record<string, string> = JSON.parse(process.env.EDITION_COVERS ?? "{}");

function archiveCover(issue: PublishedDiscussionSummary) {
  const { jpg } = editionFiles(issue, false);
  return coverVersions[jpg]?.endsWith(".webp") ? coverVersions[jpg] : jpg;
}

function IssueReader({ issue, issues }: Pick<DailyDigestProps, "issues"> & { issue: PublishedDiscussionSummary }) {
  const files = editionFiles(issue, false);
  const [reading, setReading] = useState(false);
  const [failed, setFailed] = useState(false);
  // The newspaper is the very image in Share. Keep text, interactive sources
  // and the weekly sentiment tab a click away, even if the image is offline.
  return (
    <>
      <div className="issue-views">
        <div role="group" aria-label="Edition view">
          <button type="button" aria-pressed={!reading} disabled={failed}
            onClick={() => setReading(false)}>Newspaper</button>
          <button type="button" aria-pressed={reading} onClick={() => setReading(true)}>Reading view</button>
        </div>
        <a href={files.pdf} target="_blank" rel="noopener noreferrer">Open PDF ↗</a>
      </div>
      {reading ? <TodayContent publishedSummary={issue} reportingDay={files.day} issues={issues} showHelp /> : (
        <a className="issue-sheet" href={files.pdf} target="_blank" rel="noopener noreferrer"
          aria-label={`Open the ${formatBriefingDate(files.day)} newspaper as a PDF in a new tab`}>
          <Image src={files.jpg} alt={`Nervos Today · ${formatBriefingDate(files.day)}`}
            width={2355} height={3280} unoptimized loading="eager"
            onError={() => { setFailed(true); setReading(true); }} />
        </a>
      )}
    </>
  );
}

export function DailyDigest({ issues, day }: DailyDigestProps) {
  const selectedDay = isDailyBriefingDate(day) ? day : null;
  const archive = briefingArchive(issues);
  const issue = selectedDay ? archive.local.get(selectedDay) : undefined;
  const moved = selectedDay && archive.externalDay(selectedDay);
  const destination = moved && archiveFolderUrl(moved);
  const files = issue ? editionFiles(issue, false) : null;
  const position = issue ? archive.recent.indexOf(issue) : -1;
  const older = archive.recent[position + 1];
  const newer = archive.recent[position - 1];
  const pageTitle = day === null ? archiveTitle : files ? `${formatBriefingDate(files.day)} Daily Briefing` : "Daily Briefing";
  useEffect(() => {
    if (destination) window.location.replace(destination);
  }, [destination]);

  if (destination && moved) {
    return (
      <p className="digest-unavailable" role="status">
        <title>{pageTitle}</title>
        Opening the <a href={destination}>{formatBriefingDate(moved)} briefing on GitHub ↗</a>…
      </p>
    );
  }

  if (day === null) {
    const availableDays = archive.recent.map((issue) => ({
      routeDay: issue.windowEnd.slice(0, 10),
      reportingDay: briefingReportingDay(issue),
      cover: archiveCover(issue),
    }));

    return (
      <div className="digest-page digest-archive today-overview">
        <title>{pageTitle}</title>
        <header className="digest-header">
          <h1>{archiveTitle}</h1>
          <span className="archive-count">{availableDays.length} {availableDays.length === 1 ? "issue" : "issues"} · UTC dates</span>
        </header>
        {availableDays.length > 0 && (
          <p className="archive-note">Open a cover to read the briefing or download it as a PDF, JPG or Markdown file.</p>
        )}
        {availableDays.length === 0 && (
          <p className="digest-unavailable" role="status">No recent briefings are available.</p>
        )}
        <ul className="digest-issues" aria-label="Published briefings" role="list">
          {availableDays.map(({ routeDay, reportingDay, cover }, index) => (
            <li key={routeDay}>
              <a href={`${archiveHref}&day=${routeDay}`} target="_blank" rel="noopener noreferrer">
                <span className="digest-cover">
                  <Image src={cover} fill alt="" loading={index === 0 ? "eager" : "lazy"} unoptimized={cover.endsWith(".webp")}
                    sizes="(max-width: 429px) 44vw, (max-width: 555px) 30vw, (max-width: 685px) 22vw, (max-width: 809px) 18vw, (max-width: 1720px) 15vw, 250px" />
                </span>
                <span className="digest-issue-title">
                  <small>{index === 0 ? "Latest issue" : weekday.format(Date.parse(reportingDay))}</small>
                  <time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time>
                  <span aria-hidden="true">↗</span>
                </span>
                <span className="sr-only">Open briefing in a new tab</span>
              </a>
            </li>
          ))}
          <li>
            <a href={fullArchiveUrl} target="_blank" rel="noopener noreferrer"
              aria-label="View more briefings on GitHub (opens in a new tab)">
              <span className="digest-cover digest-more">View more</span>
              <span className="digest-issue-title"><small>Full archive</small>GitHub <span aria-hidden="true">↗</span></span>
            </a>
          </li>
        </ul>
      </div>
    );
  }

  return (
    <div className="digest-page today-overview">
      <title>{pageTitle}</title>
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
        <>
          <IssueReader issue={issue} issues={issues} key={files.day} />
          {(older || newer) && (
            <nav className="issue-neighbors" aria-label="Browse editions">
              {[older, newer].map((neighbor, i) => {
                if (!neighbor) return null;
                const date = briefingReportingDay(neighbor);
                return (
                  <a key={date} href={archive.href(neighbor.windowEnd.slice(0, 10))} rel={i ? "next" : "prev"}>
                    <span>{i ? "Newer issue →" : "← Older issue"}</span>
                    <time dateTime={date}>{formatBriefingDate(date)}</time>
                  </a>
                );
              })}
            </nav>
          )}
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
