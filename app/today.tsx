import { getExternalUrl, sourceLabels, topicCountFormat, type Briefing, type BriefingEvent, type SourceId } from "../lib/briefing";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import "./today.css";

type DiscussionCounts = {
  newPosts: number;
  updatedThreads: number;
  bySource: { id: SourceId; newPosts: number }[];
};

type TodayOverviewProps = {
  briefing: Briefing;
  loading: boolean;
  isCurrentDay: boolean;
  latestEditorialDay: string | null;
  discussionCounts?: DiscussionCounts;
  limitedCoverage?: boolean;
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
  onOpenDigest: (day: string) => void;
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

function PublishedSummary({ summary }: { summary: PublishedDiscussionSummary }) {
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
        {summary.highlights.length > 0 && (
          <ul className="today-summary-items" aria-label="Summary highlights" role="list">
            {summary.highlights.map(({ title, detail, urls }, index) => (
              <li key={`${index}:${title}`}>
                <h3>{title}</h3>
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
        )}
      </div>
    </section>
  );
}

function DiscussionSummary({ counts, reading, limitedCoverage }: {
  counts?: DiscussionCounts;
  reading: boolean;
  limitedCoverage: boolean;
}) {
  if (reading) return <p className="today-brief-summary" role="status">Loading discussions…</p>;

  const hasForumCounts = counts?.bySource.some(({ id }) => id === "nervos-talk");
  return (
    <>
      {counts ? (
        <>
          <dl className="today-discussion-totals">
            <div>
              <dt>New posts</dt>
              <dd>{topicCountFormat.format(counts.newPosts)}</dd>
            </div>
            <div>
              <dt>Older forum threads updated</dt>
              <dd>{hasForumCounts ? topicCountFormat.format(counts.updatedThreads) : (
                <><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></>
              )}</dd>
            </div>
          </dl>
          {counts.bySource.length > 0 && (
            <div className="today-discussion-breakdown">
              <h3 id="today-source-counts">New posts by source</h3>
              <dl aria-labelledby="today-source-counts">
                {counts.bySource.map(({ id, newPosts }) => (
                  <div key={id}>
                    <dt>{sourceLabels[id]}</dt>
                    <dd>{topicCountFormat.format(newPosts)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </>
      ) : <p className="today-brief-summary">Discussion counts are unavailable.</p>}
      {limitedCoverage && <p className="today-brief-scope" role="status">Some source data is incomplete or unavailable.</p>}
    </>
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

function EventCard({ event, lead, activity, onOpen }: {
  event: BriefingEvent;
  lead: boolean;
  activity: boolean;
  onOpen: (id: string) => void;
}) {
  const date = new Date(event.updatedAt);
  const platforms = [...new Set(event.sources.map((source) => sourceLabels[source.platform]))];
  const needsVerification = !activity && event.status === "unverified";
  const status = activity ? "Collected"
    : needsVerification ? "Needs verification"
      : "Source checked";

  return (
    <article className={lead ? "today-event today-event-lead" : "today-event"}>
      <div className="today-event-kicker">
        {event.category && <span className="today-event-category">{event.category}</span>}
        <span className="today-event-status" data-status={needsVerification ? "unverified" : activity ? "collected" : "sourced"}>
          {status}
        </span>
      </div>
      <h3>
        <button type="button" className="today-event-title" onClick={() => onOpen(event.id)}>
          {event.title}
        </button>
      </h3>
      {!activity && event.summary && <p className="today-event-summary">{event.summary}</p>}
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

export function TodayOverview({ briefing, loading, isCurrentDay, latestEditorialDay, discussionCounts, limitedCoverage,
  publishedSummary, onOpenEvent, onOpenFeed, onOpenDigest }: TodayOverviewProps) {
  const date = new Date(`${briefing.day}T12:00:00+08:00`);
  const latestEditorialDate = latestEditorialDay ? new Date(`${latestEditorialDay}T12:00:00+08:00`) : null;
  const editorial = briefing.kind === "editorial";
  const activity = briefing.kind === "activity";
  const rolling = !editorial && (discussionCounts !== undefined || limitedCoverage !== undefined);
  const hasBriefing = editorial || activity;
  const reading = loading && (rolling ? !discussionCounts : briefing.kind === "empty");
  const summary = reading ? "Loading the briefing…"
    : hasBriefing ? briefing.summary : "No briefing yet.";
  const summaryTitle = rolling || activity ? (publishedSummary ? "Discussion activity" : "Discussion summary")
    : hasBriefing && !isCurrentDay ? "Latest briefing"
      : "Today’s summary";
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
      <section className="today-brief" aria-labelledby="today-brief-title" aria-busy={reading}>
        <div className="today-brief-label">
          <h2 id="today-brief-title">{summaryTitle}</h2>
          {rolling ? <p className="today-brief-date">Past 24 hours</p> : hasBriefing && Number.isFinite(date.valueOf()) && (
            <p className="today-brief-date">
              <time dateTime={briefing.day}>{dateFormat.format(date)}</time>
              <span>Beijing time</span>
            </p>
          )}
        </div>
        <div className="today-brief-copy">
          {rolling ? <DiscussionSummary counts={discussionCounts} reading={reading} limitedCoverage={!!limitedCoverage} /> : (
            <>
              {hasBriefing && !isCurrentDay && <p className="today-brief-recency">Today’s briefing is pending.</p>}
              <p className="today-brief-summary" role={reading ? "status" : undefined}>{summary}</p>
              {hasBriefing && briefing.scope && <p className="today-brief-scope">{briefing.scope}</p>}
            </>
          )}
          {(rolling || activity) && latestEditorialDay && latestEditorialDate && Number.isFinite(latestEditorialDate.valueOf()) && (
            <button className="today-brief-archive" type="button" onClick={() => onOpenDigest(latestEditorialDay)}>
              Read the latest editorial briefing ({dateFormat.format(latestEditorialDate)})
            </button>
          )}
        </div>
      </section>

      {events.length > 0 && (
        <section className="today-events" aria-labelledby="today-events-title">
          <header className="today-events-heading">
            <h2 id="today-events-title">{rolling ? "Discussion highlights" : activity ? "Active discussions" : "Key developments"}</h2>
            {rolling && <span>Beijing time</span>}
          </header>
          <div className="today-event-grid" data-kind={briefing.kind} data-count={events.length}>
            {events.map((event, index) => rolling ? <DiscussionCard key={event.id} event={event} onOpen={onOpenEvent} /> : (
              <EventCard
                key={event.id}
                event={event}
                lead={editorial && index === 0}
                activity={activity}
                onOpen={onOpenEvent}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
