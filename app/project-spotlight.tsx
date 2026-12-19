import { useId, useMemo, useState } from "react";
import { sourceLabels, type SourceId, type Topic } from "../lib/briefing";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { projectCoverage, projectSpotlight } from "../lib/project-spotlight";
import { telegramSummaries } from "../lib/today-content";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import "./project-spotlight.css";

type Props = {
  items: readonly Topic[];
  issues: readonly PublishedDiscussionSummary[];
  end: string;
  days: 7 | 30;
  loading: boolean;
  available: readonly SourceId[];
  partialTelegram?: readonly string[];
};

const limit = 5;

export function ProjectSpotlight({ items, issues, end, days, loading, available, partialTelegram = [] }: Props) {
  const heading = useId();
  const [selection, select] = useState<TopicSelection | null>(null);
  const [page, choose] = useState({ period: "", index: 0 });
  const { rows, firstDay } = useMemo(
    () => projectSpotlight(items, telegramSummaries, end, days, issues), [items, end, days, issues],
  );
  const pageCount = Math.ceil(rows.length / limit);
  const period = firstDay + "/" + end;
  const index = page.period === period && page.index < pageCount ? page.index : 0;
  const partial = available.length < 4 || partialTelegram.some(day => day >= firstDay && day <= end)
    || telegramSummaries.filter(day => day.date >= firstDay && day.date <= end).length < days;
  const peak = rows.reduce((max, row) => Math.max(max, ...row.daily), 1);
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(firstDay) + i * 86_400_000).toISOString().slice(0, 10));
  const prior = days === 7;
  return (
    <section className="analysis-panel project-spotlight" aria-labelledby={heading}>
      <div className="analysis-heading">
        <h2 id={heading}>Project Spotlight</h2>
        <span>{days}-day mentions</span>
      </div>
      {loading ? <p role="status">Loading project mentions…</p> : !rows.length ? (
        <p>No matching project names in the available records.</p>
      ) : <>
        <div className="spot-table" data-prior={prior}>
          <div className="spot-row spot-labels" aria-hidden="true">
            <span>Project &amp; sources</span><span>Daily</span>
            <span>{days} days</span>{prior && <span>Prior 7</span>}
          </div>
          <ol start={index * limit + 1}>
            {rows.slice(index * limit, (index + 1) * limit).map(row => {
              const { name, current, daily, platforms, previous } = row;
              const sources = platforms.map(source => sourceLabels[source]).join(" · ") || "Briefing only";
              const change = previous === null ? "" : previous ? `, ${previous} in the prior week` : ", no prior matches";
              return (
                <li key={name}>
                  <button type="button" className="spot-row" aria-haspopup="dialog"
                    aria-label={current.length ? `${name}, ${current.length} mentions in ${days} days${change}. ${sources}` : `${name}, ${sources}`}
                    onClick={event => {
                      event.currentTarget.focus({ preventScroll: true });
                      select({ name, start: firstDay, end, days: projectCoverage(row, issues, firstDay, end) });
                    }}>
                    <span className="spot-name"><span>{name}</span><small>{sources}</small></span>
                    <span className="spot-bars" aria-hidden="true">
                      {daily.map((n, i) => <i key={i} title={dates[i] + " · " + n} style={{ height: n / peak * 100 + "%" }} />)}
                    </span>
                    <strong>{current.length || "—"}</strong>
                    {prior && <span className="spot-previous">{previous || "—"}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
        {pageCount > 1 && <div className="spot-pages">
          <button type="button" className="spot-back" disabled={!index}
            onClick={() => choose({ period, index: index - 1 })}>← Prev</button>
          <span aria-live="polite">{index * limit + 1}–{Math.min(rows.length, (index + 1) * limit)} of {rows.length}</span>
          <button type="button" className="spot-next" disabled={index + 1 === pageCount}
            onClick={() => choose({ period, index: index + 1 })}>Next →</button>
        </div>}
        <div className="spot-note">
          {partial && "Partial coverage. "}Counts use available titles, excerpts and public Telegram summaries. A dash means no recorded match.
        </div>
      </>}
      {selection && <TopicDialog topic={selection} onClose={() => select(null)} />}
    </section>
  );
}
