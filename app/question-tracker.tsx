import { useId, useState } from "react";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { questionHistory } from "../lib/discussion-notes";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { QuestionDialog } from "./discussion-notes";
import "./question-tracker.css";

const labels = { all: "All", open: "Tracking", updated: "Updated", responded: "Replied", resolved: "Resolved" };
type Filter = keyof typeof labels;
const filters = Object.keys(labels) as Filter[];
const pageSize = 5;

function elapsed(days: number) {
  if (!days) return "This issue";
  return days === 1 ? "1 day since update" : `${days} days since update`;
}

export function QuestionTracker({ issues }: { issues: readonly PublishedDiscussionSummary[] }) {
  const heading = useId();
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(pageSize);
  const [selected, select] = useState<string | null>(null);
  const end = issues[0]?.windowStart.slice(0, 10);
  const history = end ? questionHistory(issues, telegramSummaries, end, discussionSummaryArchiveDays) : [];
  const active = history.find(row => row.thread.id === selected)?.thread;
  const rows = filter === "all" ? history : history.filter(row => row.status === filter);
  return (
    <section className="analysis-panel question-tracker" aria-labelledby={heading}>
      <div className="analysis-heading">
        <h2 id={heading}>What to Watch</h2>
        <span>Past {discussionSummaryArchiveDays} days</span>
      </div>
      <div className="tracker-filters" role="group" aria-label="Filter by latest status">
        {filters.map(value => (
          <button key={value} type="button" aria-pressed={value === filter}
            onClick={() => { setFilter(value); setLimit(pageSize); }}>
            <span>{labels[value]}</span>
            <strong>{value === "all" ? history.length : history.filter(item => item.status === value).length}</strong>
          </button>
        ))}
      </div>
      {rows.length ? (
        <ul className="tracker-questions" role="list">
          {rows.slice(0, limit).map(({ thread, daysSinceUpdate, status }) => (
            <li key={thread.id}>
              <button type="button" className="question-open" aria-haspopup="dialog"
                onClick={event => { event.currentTarget.focus({ preventScroll: true }); select(thread.id); }}>
                <span>
                  <small>{labels[status]} · {elapsed(daysSinceUpdate)}</small>
                  {thread.question}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{history.length ? "No items with this status." : "No items recorded yet."}</p>
      )}
      <footer className="tracker-footer">
        {end && <span>Through <time dateTime={end}>{formatBriefingDate(end)}</time> UTC</span>}
        {rows.length > pageSize && (
          <button type="button" onClick={() => setLimit(limit < rows.length ? limit + pageSize : pageSize)}>
            {limit < rows.length ? "Show more" : "Show less"}
          </button>
        )}
      </footer>
      {active && <QuestionDialog thread={active} onClose={() => select(null)} />}
    </section>
  );
}
