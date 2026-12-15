import { getExternalUrl, sourceLabels, topicCountFormat, type Briefing, type BriefingEvent } from "../lib/briefing";
import { discussionSummaryCategories } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import "./today.css";

type TodayOverviewProps = {
  briefing: Briefing;
  isCurrentDay: boolean;
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
};

const dateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "long",
  day: "numeric",
};

const updateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const dateFormat = new Intl.DateTimeFormat("en-US", dateOptions);
const updateFormat = new Intl.DateTimeFormat("en-US", updateOptions);
const summaryTimeFormat = new Intl.DateTimeFormat("en-US", {
  ...updateOptions, month: "short", year: "numeric", second: "2-digit",
});

function SummaryItems({ highlights, grouped = false }: { highlights: PublishedDiscussionSummary["highlights"]; grouped?: boolean }) {
  const Headline = grouped ? "h4" : "h3";

  return (
    <ul className="today-summary-items" aria-label={grouped ? undefined : "Summary highlights"} role="list">
      {highlights.map(({ title, detail, urls }, index) => (
        <li key={`${index}:${title}`}>
          <Headline className="today-summary-item-title">{title}</Headline>
          <p>{detail}</p>
          <div className="today-summary-links">
            {urls.map((url, linkIndex) => {
              const label = new URL(url).hostname === "talk.nervos.org" ? "Nervos Talk" : "X";
              return (
                <a className="today-original-link" href={url} target="_blank" rel="noopener noreferrer" key={url}
                  aria-label={`${label} source ${linkIndex + 1} for ${title}`}>
                  {label} <span aria-hidden="true">↗</span>
                </a>
              );
            })}
          </div>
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
        <p className="today-brief-date">Beijing time</p>
        <dl className="today-summary-metadata">
          <div>
            <dt>Reporting window</dt>
            <dd className="today-summary-window">
              <time dateTime={summary.windowStart}>{summaryTimeFormat.format(Date.parse(summary.windowStart))}</time>
              <span aria-hidden="true">–</span><span className="sr-only"> to </span>
              <time dateTime={summary.windowEnd}>{summaryTimeFormat.format(Date.parse(summary.windowEnd))}</time>
            </dd>
          </div>
          <div>
            <dt>Generated</dt>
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

function DiscussionCard({ event, onOpen }: { event: BriefingEvent; onOpen: (id: string) => void }) {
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
            <span>{newPost ? "Posted" : "Updated"} <time dateTime={at}>{updateFormat.format(instant)}</time></span>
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

function EventCard({ event, lead, onOpen }: {
  event: BriefingEvent;
  lead: boolean;
  onOpen: (id: string) => void;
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
          <span>Updated <time dateTime={event.updatedAt}>{updateFormat.format(date)}</time></span>
        )}
      </div>
    </article>
  );
}

export function TodayOverview({ briefing, isCurrentDay, publishedSummary, onOpenEvent, onOpenFeed }: TodayOverviewProps) {
  const date = new Date(`${briefing.day}T12:00:00+08:00`);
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

      {publishedSummary && <PublishedSummary summary={publishedSummary} />}
      {editorial && (
        <section className="today-brief" aria-labelledby="today-brief-title">
          <div className="today-brief-label">
            <h2 id="today-brief-title">{isCurrentDay ? "Today’s summary" : "Latest briefing"}</h2>
            {Number.isFinite(date.valueOf()) && (
              <p className="today-brief-date">
                <time dateTime={briefing.day}>{dateFormat.format(date)}</time>
                <span>Beijing time</span>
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
            {!editorial && <span>Beijing time</span>}
          </header>
          <div className="today-event-grid" data-kind={briefing.kind} data-count={events.length}>
            {events.map((event, index) => editorial ? (
              <EventCard
                key={event.id}
                event={event}
                lead={index === 0}
                onOpen={onOpenEvent}
              />
            ) : <DiscussionCard key={event.id} event={event} onOpen={onOpenEvent} />)}
          </div>
        </section>
      )}
    </div>
  );
}
