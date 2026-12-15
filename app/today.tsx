import { Fragment, type ReactNode } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, type BriefingEvent, type Topic } from "../lib/briefing";
import { discussionSummaryCategories } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { useLocalTimeFormatter } from "./local-time";
import { TopicList } from "./topic-list";
import "./today.css";

type TodayOverviewProps = {
  featuredTopics: readonly Topic[];
  platforms: ReactNode;
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
};

const updateOptions: Intl.DateTimeFormatOptions = {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const summaryTimeFormat = new Intl.DateTimeFormat("en-US", {
  ...updateOptions, timeZone: "UTC", month: "short", year: "numeric", second: "2-digit",
});
const summaryDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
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

export function PublishedSummary({ summary }: { summary: PublishedDiscussionSummary }) {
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
            <dd>
              <time className="today-summary-date" dateTime={summary.windowStart.slice(0, 10)}>
                {summaryDateFormat.format(Date.parse(summary.windowStart))}
              </time>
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
        <span className="today-event-status">{event.category}</span>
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

export function DiscussionHighlights({ highlights, onOpenEvent, showEmpty = false }: {
  highlights: readonly BriefingEvent[];
  onOpenEvent: (id: string) => void;
  showEmpty?: boolean;
}) {
  const timeFormat = useLocalTimeFormatter(updateOptions);
  if (!highlights.length && !showEmpty) return null;

  return (
    <section className="today-events" aria-labelledby="today-events-title">
      <header className="today-events-heading">
        <h2 id="today-events-title">Worth Reading</h2>
      </header>
      {highlights.length > 0 ? (
        <div className="today-event-grid" data-count={highlights.length}>
          {highlights.map((event) => <DiscussionCard key={event.id} event={event} onOpen={onOpenEvent} timeFormat={timeFormat} />)}
        </div>
      ) : <p className="today-events-empty">No discussions were selected for this issue.</p>}
    </section>
  );
}

export function TodayOverview({ featuredTopics, platforms, publishedSummary, onOpenEvent, onOpenFeed }: TodayOverviewProps) {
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
      {featuredTopics.length > 0 && (
        <section className="today-events today-worth-reading" aria-labelledby="today-worth-reading-title">
          <header className="today-events-heading">
            <h2 id="today-worth-reading-title">Worth Reading Today</h2>
          </header>
          <div className="feed-panel">
            <TopicList topics={featuredTopics} onOpenTopic={({ source, id }) => onOpenEvent(`${source}/${id}`)} label="Selected discussions" />
          </div>
        </section>
      )}
    </div>
  );
}
