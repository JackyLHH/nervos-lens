import { useSharePanel } from "./analysis-share";
import { useId, useMemo, useState } from "react";
import { selectWatchItems, watchFilters, watchLabels } from "../lib/analysis-follow-ups";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import { questionHistory } from "../lib/discussion-notes";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { ReportLink, ReportTools, useAnalysisControls } from "./analysis-navigation";
import { AnalysisHelp } from "./analysis-help";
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
  useSharePanel("watch", () => ({
    choice: filter, filter: watchLabels[filter], items: visible.map(({ thread, status }) => ({
      title: thread.question, status: watchLabels[status], date: thread.updates[0].date,
    })),
  }));
  return (
    <section className="analysis-panel question-tracker" data-expanded={expanded}
      aria-labelledby={expanded ? undefined : heading} aria-label={expanded ? "Tracked items" : undefined}>
      {!expanded && <div className="analysis-heading">
        <h2 id={heading}>What to Watch<AnalysisHelp label="About What to Watch" href="/?view=methodology#analysis">
          Dates and statuses reflect the latest update. Open an item for its timeline and sources.
        </AnalysisHelp></h2>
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
      {expanded && <ReportTools placeholder="Search updates" toggleLabel="Sort" searchLabel="Search items or updates" noun="items" count={rows.length} total={history.length}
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
                  {expanded ? <>
                    <span className="tracker-status" data-status={status}>{watchLabels[status]}</span>
                    <time dateTime={thread.updates[0].date}>{formatBriefingDate(thread.updates[0].date)}</time>
                  </> : <small>{watchLabels[status]} · <time dateTime={thread.updates[0].date}>{formatBriefingDate(thread.updates[0].date)}</time></small>}
                  <span className="tracker-title">{thread.question}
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
        <span className="sr-only" role="status">{watchLabels[filter]} · Showing {visible.length} of {rows.length}</span>
        <span>Through <time dateTime={end}>{formatBriefingDate(end)}</time> UTC</span>
        {rows.length > 0 && <ReportLink report="watch">
          {filter === "all" ? "View full list" : "View matches"}
        </ReportLink>}
      </footer>}
      {active && <QuestionDialog thread={active} onClose={() => select(null)} />}
    </section>
  );
}
