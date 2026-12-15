import { useMemo } from "react";
import { getExternalUrl, sourceLabels, type Briefing, type SourceId, type Topic } from "../lib/briefing";
import { localCalendarDay, useLocalTimeFormatter, useLocalTimeZone } from "./local-time";
import "./daily-digest.css";

type DailyDigestProps = {
  items: readonly Topic[];
  editorial: Briefing | null;
  now: number | null;
  day: string | null;
  onSelectDay: (day: string) => void;
  onBrowse: () => void;
};

const sources: SourceId[] = ["x", "nervos-talk", "reddit", "telegram"];
const sourceUnits: Record<SourceId, string> = {
  x: "post", reddit: "discussion", "nervos-talk": "topic", telegram: "message",
};
const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" });
const timeOptions: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const previewLimit = 5;

function dateLabel(day: string) {
  return dateFormat.format(Date.parse(`${day}T00:00:00Z`));
}

function sourceUnit(source: SourceId, count: number) {
  const unit = sourceUnits[source];
  return count === 1 ? unit : `${unit}s`;
}

function isCalendarDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}

function recordsByDay(items: readonly Topic[], cutoff: number, timeZone: string) {
  const grouped = new Map<string, Topic[]>();
  const seen = new Set<string>();
  for (const item of items) {
    if (!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(item.publishedAt)
      || !isCalendarDay(item.publishedAt.slice(0, 10))) continue;
    const publishedAt = Date.parse(item.publishedAt);
    if (!Number.isFinite(publishedAt) || publishedAt > cutoff) continue;
    const key = `${item.source}/${item.id}`;
    if (seen.has(key)) continue;
    const day = localCalendarDay(publishedAt, timeZone);
    if (!day) continue;
    seen.add(key);
    const records = grouped.get(day) ?? [];
    records.push(item);
    grouped.set(day, records);
  }
  return grouped;
}

function TopicList({ topics, timeFormat }: { topics: readonly Topic[]; timeFormat: Intl.DateTimeFormat }) {
  return (
    <ul className="digest-topic-list">
      {topics.map((topic) => {
        const url = getExternalUrl(topic.url);
        return (
          <li key={topic.id}>
            <time dateTime={topic.publishedAt}>{timeFormat.format(Date.parse(topic.publishedAt))}</time>
            {url ? <a href={url} target="_blank" rel="noopener noreferrer">{topic.title}</a> : <span>{topic.title}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function DailyDigest({ items, editorial, now, day, onSelectDay, onBrowse }: DailyDigestProps) {
  const timeZone = useLocalTimeZone();
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const today = now === null ? "" : localCalendarDay(now, timeZone);
  const editorialDay = editorial?.kind === "editorial" && isCalendarDay(editorial.day) && (!today || editorial.day <= today)
    ? editorial.day : null;
  const archive = useMemo(() => recordsByDay(items, now ?? Infinity, timeZone), [items, now, timeZone]);
  const availableDays = Array.from(new Set([...archive.keys(), ...(editorialDay ? [editorialDay] : [])])).sort().reverse();
  const latest = availableDays[0] ?? null;
  const selectedDay = day && isCalendarDay(day) ? day : latest;
  const hasIssue = editorial !== null && selectedDay !== null && selectedDay === editorialDay;
  const dayItems = selectedDay === null ? [] : archive.get(selectedDay) ?? [];
  const groups = sources.map((source) => ({
    source,
    topics: dayItems.filter((item) => item.source === source).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
  }));
  const isUnavailable = selectedDay !== null && !hasIssue && dayItems.length === 0;

  return (
    <div className="digest-page">
      <header className="digest-header">
        <div>
          <h1>Daily Briefing</h1>
          <p>Browse daily ecosystem discussions and available editorial briefings.</p>
        </div>
        <div className="digest-date-controls">
          <label htmlFor="digest-date">Select a date</label>
          <select id="digest-date" value={selectedDay ?? ""} disabled={availableDays.length === 0} onChange={(event) => onSelectDay(event.target.value)}>
            {selectedDay === null && <option value="">No dates available</option>}
            {isUnavailable && <option value={selectedDay}>{dateLabel(selectedDay)} · No archive</option>}
            {availableDays.map((date) => (
              <option key={date} value={date}>{dateLabel(date)} · {date === editorialDay ? "Editorial briefing" : "Discussions"}</option>
            ))}
          </select>
          {latest && selectedDay !== latest && (
            <button type="button" onClick={() => onSelectDay(latest)}>Back to latest</button>
          )}
        </div>
      </header>

      {hasIssue && (
        <section className="digest-issue" aria-labelledby="digest-issue-title">
          <div className="digest-issue-top">
            <h2 id="digest-issue-title">Editorial briefing</h2>
            <time dateTime={editorial.day}>{dateLabel(editorial.day)}</time>
          </div>
          <p className="digest-issue-summary">{editorial.summary}</p>
          <p className="digest-issue-scope">{editorial.scope}</p>
          <ul className="digest-issue-events">
            {editorial.events.map((event) => (
              <li key={event.id}>
                <h3>{event.title}</h3>
                <p>{event.summary}</p>
                <ul className="digest-issue-links">
                  {event.sources.map((source) => {
                    const url = getExternalUrl(source.url);
                    return url && <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>;
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="digest-coverage" aria-labelledby="digest-coverage-title">
        <div className="digest-section-heading">
          <h2 id="digest-coverage-title">Discussion coverage</h2>
          {selectedDay && <time dateTime={selectedDay}>{dateLabel(selectedDay)}</time>}
        </div>
        <p className="digest-note">Posts are grouped by publication date in your local time. Counts reflect the records this site has collected.</p>
        <dl className="digest-source-counts">
          {groups.map(({ source, topics }) => (
            <div key={source}>
              <dt>{sourceLabels[source]}</dt>
              <dd>{topics.length ? <><strong>{topics.length}</strong> {sourceUnit(source, topics.length)}</> : "No records"}</dd>
            </div>
          ))}
        </dl>
        {selectedDay && selectedDay === today && <p className="digest-note">Today’s records are still accumulating.</p>}
      </section>

      {dayItems.length > 0 ? (
        <section className="digest-discussions" aria-labelledby="digest-discussions-title">
          <div className="digest-section-heading">
            <h2 id="digest-discussions-title">Discussions for this day</h2>
            <button type="button" onClick={onBrowse}>Browse discussions</button>
          </div>
          <div className="digest-discussion-groups">
            {groups.filter(({ topics }) => topics.length > 0).map(({ source, topics }) => (
              <section key={source} className="digest-discussion-group" aria-labelledby={`digest-source-${source}`}>
                <h3 id={`digest-source-${source}`}>{sourceLabels[source]}</h3>
                <TopicList topics={topics.slice(0, previewLimit)} timeFormat={timeFormat} />
                {topics.length > previewLimit && (
                  <details className="digest-more-topics">
                    <summary>Show {topics.length - previewLimit} more</summary>
                    <TopicList topics={topics.slice(previewLimit)} timeFormat={timeFormat} />
                  </details>
                )}
              </section>
            ))}
          </div>
        </section>
      ) : (
        <p className="digest-unavailable" role="status">
          {hasIssue ? "An editorial briefing is available for this date. There are no collected discussions for the same day yet." : selectedDay
            ? "No briefing or discussion records for this date."
            : "No briefings or discussion records available yet."}
        </p>
      )}
    </div>
  );
}
