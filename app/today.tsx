import { Fragment, type ReactNode } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, type Briefing, type BriefingEvent } from "../lib/briefing";
import { discussionSummaryCategories } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { useLocalTimeFormatter } from "./local-time";
import "./today.css";

type TodayOverviewProps = {
  briefing: Briefing;
  isCurrentDay: boolean;
  platforms: ReactNode;
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
};

const dateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
};

const updateOptions: Intl.DateTimeFormatOptions = {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const dateFormat = new Intl.DateTimeFormat("en-US", dateOptions);
const summaryTimeFormat = new Intl.DateTimeFormat("en-US", {
  ...updateOptions, timeZone: "UTC", month: "short", year: "numeric", second: "2-digit",
});

function SummaryItems({ highlights, grouped = false }: { highlights: PublishedDiscussionSummary["highlights"]; grouped?: boolean }) {
  return (
    <ul className="today-summary-items" aria-label={grouped ? undefined : "Summary highlights"} role="list">
      {highlights.map(({ title, detail, urls }, index) => (
        <li key={`${index}:${urls[0]}`}>
          <p>
            {detail}
            {urls.map((url, linkIndex) => {
              const label = new URL(url).hostname === "talk.nervos.org" ? "Nervos Talk" : "X";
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
  const groups = discussionSummaryCategories.map((category) => ({
    category,
    highlights: summary.highlights.filter((item) => item.category === category),
  })).filter(({ highlights }) => highlights.length > 0);

  return (
    <section className="today-brief today-published-summary" aria-labelledby="today-published-summary-title">
      <div className="today-brief-label">
        <h2 id="today-published-summary-title">Discussion summary</h2>
        <dl className="today-summary-metadata">
          <div>
            <dt>Reporting window (UTC)</dt>
            <dd className="today-summary-window">
              <time dateTime={summary.windowStart}>{summaryTimeFormat.format(Date.parse(summary.windowStart))}</time>
              <span aria-hidden="true">–</span><span className="sr-only"> to </span>
              <time dateTime={summary.windowEnd}>{summaryTimeFormat.format(Date.parse(summary.windowEnd))}</time>
            </dd>
          </div>
          <div>
            <dt>Generated (UTC)</dt>
            <dd><time dateTime={summary.generatedAt}>{summaryTimeFormat.format(Date.parse(summary.generatedAt))}</time></dd>
          </div>
          <div>
            <dt>Sources</dt>
            <dd>{summary.sources.map((source) => sourceLabels[source]).join(" · ")}</dd>
          </div>
        </dl>
      </div>
      <div className="today-brief-copy">
        <p className="today-brief-summary">{summary.overview}</p>
        {groups.length > 0 ? (
          <div className="today-summary-groups">
            {groups.map(({ category, highlights }, index) => (
              <section className="today-summary-group" aria-labelledby={`today-summary-topic-${index}`} key={category}>
                <h3 id={`today-summary-topic-${index}`}>{category}</h3>
                <SummaryItems highlights={highlights} grouped />
              </section>
            ))}
          </div>
        ) : summary.highlights.length > 0 && <SummaryItems highlights={summary.highlights} />}
      </div>
    </section>
  );
}

function DiscussionCard({ event, onOpen, timeFormat }: { event: BriefingEvent; onOpen: (id: string) => void; timeFormat: Intl.DateTimeFormat }) {
  const newPost = event.category === "New post";
  const at = newPost ? event.timeline[0]?.at ?? event.updatedAt : event.updatedAt;
  const instant = Date.parse(at);
  const source = event.sources[0];
  const original = source && getExternalUrl(source.url);
  const replies = event.replyCount;

  return (
    <article className="today-event today-discussion">
      <div className="today-event-kicker">
        {source && <span className="today-event-category">{sourceLabels[source.platform]}</span>}
        <span className="today-event-status" data-status="collected">{event.category}</span>
      </div>
      <h3>
        <button type="button" className="today-event-title" onClick={() => onOpen(event.id)}>{event.title}</button>
      </h3>
      <div className="today-event-meta">
        <div className="today-discussion-details">
          {Number.isFinite(instant) && (
            <span>{newPost ? "Posted" : "Updated"} <time dateTime={at}>{timeFormat.format(instant)}</time></span>
          )}
          {replies != null && <span>{topicCountFormat.format(replies)} {replies === 1 ? "reply" : "replies"}</span>}
        </div>
        {original && (
          <a className="today-original-link" href={original} target="_blank" rel="noopener noreferrer" aria-label={`Open original for ${event.title}`}>
            Original <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>
    </article>
  );
}

function EventCard({ event, lead, onOpen, timeFormat }: {
  event: BriefingEvent;
  lead: boolean;
  onOpen: (id: string) => void;
  timeFormat: Intl.DateTimeFormat;
}) {
  const date = new Date(event.updatedAt);
  const platforms = [...new Set(event.sources.map((source) => sourceLabels[source.platform]))];
  const needsVerification = event.status === "unverified";

  return (
    <article className={lead ? "today-event today-event-lead" : "today-event"}>
      <div className="today-event-kicker">
        {event.category && <span className="today-event-category">{event.category}</span>}
        <span className="today-event-status" data-status={needsVerification ? "unverified" : "sourced"}>
          {needsVerification ? "Needs verification" : "Source checked"}
        </span>
      </div>
      <h3>
        <button type="button" className="today-event-title" onClick={() => onOpen(event.id)}>
          {event.title}
        </button>
      </h3>
      {event.summary && <p className="today-event-summary">{event.summary}</p>}
      {lead && event.confirmed.length > 0 && (
        <ul className="today-event-highlights">
          {event.confirmed.slice(0, 2).map((fact) => <li key={fact.text}>{fact.text}</li>)}
        </ul>
      )}
      <div className="today-event-meta">
        {platforms.length > 0 && <span>{platforms.join(" · ")}</span>}
        {Number.isFinite(date.valueOf()) && (
          <span>Updated <time dateTime={event.updatedAt}>{timeFormat.format(date)}</time></span>
        )}
      </div>
    </article>
  );
}

export function TodayOverview({ briefing, isCurrentDay, platforms, publishedSummary, onOpenEvent, onOpenFeed }: TodayOverviewProps) {
  const date = new Date(`${briefing.day}T00:00:00Z`);
  const timeFormat = useLocalTimeFormatter(updateOptions);
  const editorial = briefing.kind === "editorial";
  const { events } = briefing;

  return (
    <div className="today-overview">
      <header className="today-masthead">
        <div>
          <h1><span>Nervos</span> Today</h1>
          <p className="today-masthead-description">Nervos ecosystem updates, community discussions, and original sources.</p>
        </div>
        <button type="button" className="today-feed-button" onClick={onOpenFeed}>Browse discussions</button>
      </header>

      {platforms}
      {publishedSummary && <PublishedSummary summary={publishedSummary} />}
      {editorial && (
        <section className="today-brief" aria-labelledby="today-brief-title">
          <div className="today-brief-label">
            <h2 id="today-brief-title">{isCurrentDay ? "Today’s summary" : "Latest briefing"}</h2>
            {Number.isFinite(date.valueOf()) && (
              <p className="today-brief-date">
                <time dateTime={briefing.day}>{dateFormat.format(date)}</time>
              </p>
            )}
          </div>
          <div className="today-brief-copy">
            {!isCurrentDay && <p className="today-brief-recency">Today’s briefing is pending.</p>}
            <p className="today-brief-summary">{briefing.summary}</p>
            {briefing.scope && <p className="today-brief-scope">{briefing.scope}</p>}
          </div>
        </section>
      )}

      {events.length > 0 && (
        <section className="today-events" aria-labelledby="today-events-title">
          <header className="today-events-heading">
            <h2 id="today-events-title">{editorial ? "Key developments" : "Discussion highlights"}</h2>
          </header>
          <div className="today-event-grid" data-kind={briefing.kind} data-count={events.length}>
            {events.map((event, index) => editorial ? (
              <EventCard
                key={event.id}
                event={event}
                lead={index === 0}
                onOpen={onOpenEvent}
                timeFormat={timeFormat}
              />
            ) : <DiscussionCard key={event.id} event={event} onOpen={onOpenEvent} timeFormat={timeFormat} />)}
          </div>
        </section>
      )}
    </div>
  );
}
