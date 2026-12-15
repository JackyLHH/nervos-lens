import { publishedDiscussionEvents } from "../lib/briefing";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { DiscussionHighlights, PublishedSummary } from "./today";
import "./daily-digest.css";

type DailyDigestProps = {
  issues: readonly PublishedDiscussionSummary[];
  day: string | null;
  onSelectDay: (day: string) => void;
  onOpenEvent: (id: string, day: string) => void;
};

const dateFormat = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "long" });

function dateLabel(day: string) {
  return dateFormat.format(Date.parse(day));
}

function isCalendarDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = Date.parse(day);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}

export function DailyDigest({ issues, day, onSelectDay, onOpenEvent }: DailyDigestProps) {
  const issuesByDay = new Map(issues.map((issue) => [issue.windowEnd.slice(0, 10), issue]));
  const availableDays = [...issuesByDay.keys()].sort().reverse();
  const latest = availableDays[0] ?? null;
  const selectedDay = day && isCalendarDay(day) ? day : latest;
  const issue = selectedDay ? issuesByDay.get(selectedDay) : undefined;

  return (
    <div className="digest-page today-overview">
      <header className="digest-header">
        <h1>Daily Briefing</h1>
        <div className="digest-date-controls">
          <label htmlFor="digest-date">Select a date</label>
          <select id="digest-date" value={selectedDay ?? ""} disabled={!availableDays.length} onChange={(event) => onSelectDay(event.target.value)}>
            {!selectedDay && <option value="">No published briefings</option>}
            {selectedDay && !issue && <option value={selectedDay}>{dateLabel(selectedDay)} · No briefing</option>}
            {availableDays.map((date) => <option key={date} value={date}>{dateLabel(date)}</option>)}
          </select>
          {latest && selectedDay !== latest && (
            <button type="button" onClick={() => onSelectDay(latest)}>Back to latest</button>
          )}
        </div>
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
          {selectedDay ? <>No briefing is available for <time dateTime={selectedDay}>{dateLabel(selectedDay)}</time>.</>
            : "No briefings have been published yet."}
        </p>
      )}
    </div>
  );
}
