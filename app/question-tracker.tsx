import { useId, useMemo, useState } from "react";
import { selectWatchItems, watchFilters, watchLabels } from "../lib/analysis-follow-ups";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { questionHistory } from "../lib/discussion-notes";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { ReportLink, ReportTools, useAnalysisControls } from "./analysis-navigation";
import { QuestionDialog } from "./discussion-notes";
import "./question-tracker.css";

const sentences = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("en", { granularity: "sentence" }) : null;

function openingSentence(detail: string) {
  return sentences?.segment(detail).containing(0)?.segment.trim() || detail;
}

export function QuestionTracker({ issues, expanded = false }: {
  issues: readonly PublishedDiscussionSummary[];
  expanded?: boolean;
}) {
  const heading = useId();
  const { get, set } = useAnalysisControls();
  const [selected, select] = useState<string | null>(null);
  const end = issues[0]?.windowStart.slice(0, 10);
  const history = useMemo(() => end ? questionHistory(issues, telegramSummaries, end, discussionSummaryArchiveDays) : [], [issues, end]);
  const active = history.find(row => row.thread.id === selected)?.thread;
  const { filter, query, oldest, matches, rows } = selectWatchItems(history, {
    expanded, choice: get("watchFilter"), q: get("q"), sort: get("sort"),
  });
  const visible = expanded ? rows : rows.slice(0, 3);
  return (
    <section className="analysis-panel question-tracker" data-expanded={expanded}
      aria-labelledby={expanded ? undefined : heading} aria-label={expanded ? "Tracked items" : undefined}>
      {!expanded && <div className="analysis-heading">
        <h2 id={heading}>What to Watch</h2>
        <span>Past {discussionSummaryArchiveDays} days</span>
      </div>}
      <div className="tracker-filters" role="group" aria-label="Filter by latest status">
        {watchFilters.map(value => {
          const count = value === "all" ? matches.length : matches.filter(item => item.status === value).length;
          return <button key={value} type="button" aria-pressed={value === filter}
            disabled={!expanded && !count && value !== filter && value !== "all"}
            onClick={() => set({ watchFilter: value === "all" ? "" : value })}>
            <span>{watchLabels[value]}</span>
            <strong>{history.length ? count : "—"}</strong>
          </button>;
        })}
      </div>
      {!expanded && history.length > 0 && <p className="tracker-intro">Open a story for its timeline and sources. Dates show the latest update.</p>}
      {expanded && <p className="report-intro">Select an item to see its history and sources. Dates show the latest update.</p>}
      {expanded && <ReportTools placeholder="Search items or updates" noun="items" count={rows.length} total={history.length}
        active={oldest || filter !== "all"} onReset={() => set({ watchFilter: "", q: "", sort: "" })}>
        <select aria-label="Sort by last update" value={oldest ? "oldest" : ""}
          onChange={event => set({ sort: event.target.value })}>
          <option value="">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
      </ReportTools>}
      {visible.length ? (
        <ul className="tracker-questions" role="list">
          {visible.map(({ thread, status }) => (
            <li key={thread.id}>
              <button type="button" className="question-open" aria-haspopup="dialog"
                onClick={event => { event.currentTarget.focus({ preventScroll: true }); select(thread.id); }}>
                <span className="tracker-entry">
                  <small>{watchLabels[status]} · <time dateTime={thread.updates[0].date}>{formatBriefingDate(thread.updates[0].date)}</time></small>
                  <span>{thread.question}
                    {query && !thread.question.toLowerCase().includes(query) && <em>Match in update history</em>}
                  </span>
                  {!expanded && visible.length < 3 && thread.updates[0].stories[0] && (
                    <span className="tracker-excerpt">{openingSentence(thread.updates[0].stories[0].detail)}</span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">{!history.length ? "No items recorded yet."
          : !matches.length ? "No items match your search." : "No items with this status."}</p>
      )}
      {!expanded && end && <footer className="tracker-footer">
        <span role="status">{visible.length < rows.length && `${visible.length} of ${rows.length} · `}Through <time dateTime={end}>{formatBriefingDate(end)}</time> UTC</span>
        {rows.length > 0 && <ReportLink report="watch">
          {rows.length === 1 ? "View watch list"
            : "Browse all " + rows.length + (rows.length < history.length ? " matches" : " items")}
        </ReportLink>}
      </footer>}
      {active && <QuestionDialog thread={active} onClose={() => select(null)} />}
    </section>
  );
}
