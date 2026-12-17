import { Fragment } from "react";
import { sourceLabels } from "../lib/briefing";
import { briefingReportingDay, formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { briefingHighlightGroups, formatSummaryGeneratedTime, getTodayContent } from "../lib/today-content";
import { TelegramSummarySection } from "./telegram-summary";
import "./today.css";

type TodayOverviewProps = {
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenFeed: () => void;
};

function SummaryItems({ highlights, grouped = false }: { highlights: PublishedDiscussionSummary["highlights"]; grouped?: boolean }) {
  return (
    <ul className="today-summary-items" aria-label={grouped ? undefined : "Summary highlights"} role="list">
      {highlights.map(({ title, detail, urls }, index) => (
        <li key={`${index}:${urls[0]}`}>
          <p>
            {detail}
            {urls.map((url, linkIndex) => {
              const { hostname } = new URL(url);
              const label = hostname === "talk.nervos.org" ? "Nervos Talk" : hostname === "www.reddit.com" ? "Reddit" : "X";
              const sourceLabel = `${label} source${urls.length > 1 ? ` ${linkIndex + 1}` : ""}`;
              return (
                <Fragment key={url}>
                  {linkIndex === 0 ? " " : " · "}
                  <a className="today-summary-source" href={url} target="_blank" rel="noopener noreferrer"
                    aria-label={title ? `${sourceLabel} for ${title}` : sourceLabel}>{label}</a>
                </Fragment>
              );
            })}
          </p>
        </li>
      ))}
    </ul>
  );
}

function PublishedSummary({ summary }: { summary: PublishedDiscussionSummary }) {
  const reportingDay = briefingReportingDay(summary);
  const groups = briefingHighlightGroups(summary);

  return (
    <section className="today-brief today-published-summary" aria-labelledby="today-published-summary-title">
      <div className="today-brief-label">
        <h2 id="today-published-summary-title">Discussion summary</h2>
        <dl className="today-summary-metadata">
          <div>
            <dt>Reporting window (UTC)</dt>
            <dd>
              <time className="today-summary-date" dateTime={reportingDay}>
                {formatBriefingDate(reportingDay)}
              </time>
            </dd>
          </div>
          <div>
            <dt>Generated (UTC)</dt>
            <dd><time dateTime={summary.generatedAt}>{formatSummaryGeneratedTime(summary.generatedAt)}</time></dd>
          </div>
          <div>
            <dt>Sources</dt>
            <dd>{summary.sources.map((source) => sourceLabels[source]).join(" · ")}</dd>
          </div>
        </dl>
      </div>
      <div className="today-brief-copy">
        {groups.length > 0 ? (
          <>
            {groups.map(({ category, highlights }, index) => (
              <section className="today-summary-group" aria-labelledby={`today-summary-topic-${index}`} key={category}>
                <h3 id={`today-summary-topic-${index}`}>{category}</h3>
                <SummaryItems highlights={highlights} grouped />
              </section>
            ))}
          </>
        ) : summary.highlights.length > 0 ? (
          <SummaryItems highlights={summary.highlights} />
        ) : <p>No highlights for this reporting window.</p>}
      </div>
    </section>
  );
}

export function TodayContent({ publishedSummary, reportingDay }: {
  publishedSummary: PublishedDiscussionSummary | null;
  reportingDay?: string;
}) {
  const { summary, telegram } = getTodayContent(publishedSummary, reportingDay);
  return (
    <div className="today-content">
      {summary && <PublishedSummary summary={summary} />}
      {telegram && <TelegramSummarySection summary={telegram} />}
    </div>
  );
}

export function TodayOverview({ publishedSummary = null, onOpenFeed }: TodayOverviewProps) {
  return (
    <div className="today-overview">
      <header className="today-masthead">
        <div>
          <h1><span>Nervos</span> Today</h1>
          <p className="today-masthead-description">Nervos ecosystem updates, community discussions, and original sources.</p>
        </div>
        <button type="button" className="today-feed-button" onClick={onOpenFeed}>Browse discussions</button>
      </header>

      <TodayContent publishedSummary={publishedSummary} />
    </div>
  );
}
