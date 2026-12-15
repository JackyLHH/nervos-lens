import type { ReactNode } from "react";
import { getExternalUrl, sourceLabels, type BriefingEvent } from "../lib/briefing";
import { useLocalTimeFormatter } from "./local-time";

const detailDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" });

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

type EventStamp = { at: string; instant: number; dateOnly: boolean };

function readEventStamp(at: string): EventStamp | null {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i.exec(at);
  if (!match) return null;
  const day = Date.parse(`${match[1]}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return null;
  const dateOnly = at === match[1];
  const instant = dateOnly ? day : Date.parse(at);
  return Number.isFinite(instant) ? { at, instant, dateOnly } : null;
}

function EventTime({ stamp, timeFormat }: { stamp: EventStamp | null; timeFormat: Intl.DateTimeFormat }) {
  if (!stamp) return <span>Time unconfirmed</span>;
  return <time dateTime={stamp.at}>{(stamp.dateOnly ? detailDate : timeFormat).format(stamp.instant)}</time>;
}

function SourceLink({ url, children }: { url?: string; children: ReactNode }) {
  const href = url && getExternalUrl(url);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function EvidenceList({ items, empty }: { items: BriefingEvent["confirmed"]; empty: string }) {
  if (!items.length) return <p className="event-muted">{empty}</p>;
  return (
    <ul className="evidence-list">
      {items.map((item) => (
        <li key={item.text}>
          <p>{item.text} <SourceLink url={item.sourceUrl}>View source</SourceLink></p>
        </li>
      ))}
    </ul>
  );
}

export function EventDetail({ event, onBack, backLabel = "Back to Nervos Today" }: {
  event: BriefingEvent;
  onBack: () => void;
  backLabel?: string;
}) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const isActivity = event.kind === "activity";
  const platforms = [...new Set(event.sources.map((source) => source.platform))];
  const timeline = event.timeline.map((entry) => ({ ...entry, stamp: readEventStamp(entry.at) }))
    .sort((first, second) => (first.stamp?.instant ?? Infinity) - (second.stamp?.instant ?? Infinity));
  const timeLabel = event.category === "New post" && timeline.length === 1 ? "Posted" : "Updated";

  return (
    <article className="event-detail">
      <button className="event-back" type="button" onClick={onBack}>{backLabel}</button>
      <header className="event-heading">
        <div className="event-kicker">
          <span>{event.category}</span>
          <span>{timeLabel} <EventTime stamp={readEventStamp(event.updatedAt)} timeFormat={timeFormat} /></span>
        </div>
        <h1>{event.title}</h1>
        <p>{event.summary}</p>
      </header>

      <div className="event-content">
        <section className="event-timeline" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading">{isActivity ? "Discussion timeline" : "Timeline"}</h2>
          {timeline.length ? (
            <ol>
              {timeline.map((entry) => (
                <li key={`${entry.at}:${entry.text}`}>
                  <EventTime stamp={entry.stamp} timeFormat={timeFormat} />
                  <p>{entry.text} <SourceLink url={entry.sourceUrl}>View source</SourceLink></p>
                </li>
              ))}
            </ol>
          ) : <p className="event-muted">Timeline details are pending.</p>}
        </section>

        <div className="event-evidence" aria-label={isActivity ? "Collected details" : "Verification status"}>
          <section className="evidence-card evidence-confirmed" aria-labelledby="confirmed-heading">
            <h2 id="confirmed-heading">{isActivity ? "Details from the original post" : "Verified points"}</h2>
            <EvidenceList items={event.confirmed} empty="No independently verifiable conclusions so far." />
          </section>
          {!isActivity && <section className="evidence-card evidence-unverified" aria-labelledby="unverified-heading">
            <h2 id="unverified-heading">Pending verification</h2>
            <EvidenceList items={event.unverified} empty="No open verification items." />
          </section>}
        </div>
      </div>

      <section className="event-originals" aria-labelledby="originals-heading">
        <h2 id="originals-heading">{isActivity ? "Discussion source" : "Original sources"}</h2>
        {platforms.length ? platforms.map((platform) => (
          <section className="original-platform" key={platform} aria-label={sourceLabels[platform]}>
            <h3>{sourceLabels[platform]}</h3>
            <ul>
              {event.sources.filter((source) => source.platform === platform).map((source) => (
                <li key={source.url}><SourceLink url={source.url}>{source.title}</SourceLink></li>
              ))}
            </ul>
          </section>
        )) : <p className="event-muted">No source links available.</p>}
      </section>
    </article>
  );
}
