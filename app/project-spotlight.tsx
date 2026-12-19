import { useMemo, useState } from "react";
import { sourceLabels, type SourceId, type Topic } from "../lib/briefing";
import type { AnalysisWindow } from "../lib/analysis";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { ReportLink, ReportTools, useAnalysisControls } from "./analysis-navigation";
import { filterProjects, projectCoverage, projectSpotlight } from "../lib/project-spotlight";
import { telegramSummaries } from "../lib/today-content";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import "./project-spotlight.css";

type Props = {
  items: readonly Topic[];
  issues: readonly PublishedDiscussionSummary[];
  end: string;
  days: AnalysisWindow;
  loading: boolean;
  expanded?: boolean;
  available: readonly SourceId[];
  partialTelegram?: readonly string[];
};

const limit = 5;

export function ProjectSpotlight({ items, issues, end, days, loading, available, partialTelegram = [], expanded = false }: Props) {
  const { get, set } = useAnalysisControls();
  const [selection, select] = useState<TopicSelection | null>(null);
  const { rows, firstDay } = useMemo(
    () => projectSpotlight(items, telegramSummaries, end, days, issues), [items, end, days, issues],
  );
  const query = get("q");
  const source = get("platform");
  const platform = ["x", "reddit", "nervos-talk", "telegram", "briefing"].includes(source) ? source : "";
  const sort = ["name", "platforms"].includes(get("sort")) ? get("sort") : "";
  const visible = expanded ? filterProjects(rows, query, platform, sort) : rows.slice(0, limit);
  const partial = available.length < 4 || partialTelegram.some(day => day >= firstDay && day <= end)
    || telegramSummaries.filter(day => day.date >= firstDay && day.date <= end).length < days;
  const peak = rows.reduce((max, row) => Math.max(max, ...row.daily), 1);
  const most = Math.max(1, ...visible.map(row => row.current.length));
  const dates = Array.from({ length: days }, (_, i) =>
    new Date(Date.parse(firstDay) + i * 86_400_000).toISOString().slice(0, 10));
  const prior = days === 7;
  return (
    <section className="analysis-panel project-spotlight" aria-label="Project Spotlight">
      {!expanded && <div className="analysis-heading">
        <h2>Project Spotlight</h2>
        <span>{days}-day mentions</span>
      </div>}
      {loading && <p className="report-intro" role="status">Loading project mentions… Counts may change.</p>}
      {!rows.length ? !loading && (
        <p>No matching project names in the available records.</p>
      ) : <>
        {expanded && <>
          <p className="report-intro">Select a project to see its mentions. The source filter narrows the list. Totals still include every source.</p>
          <ReportTools placeholder="Search project names or aliases" count={visible.length} total={rows.length}
            noun="projects" active={!!(query || platform || sort)} onReset={() => set({ q: "", platform: "", sort: "" })}>
            <select value={platform} aria-label="Mentioned on" onChange={e => set({ platform: e.target.value })}>
              <option value="">All sources</option>
              {(["x", "nervos-talk", "reddit", "telegram"] as const).map(id => <option key={id} value={id}>{sourceLabels[id]}</option>)}
              <option value="briefing">Briefing only</option>
            </select>
            <select value={sort} aria-label="Sort projects" onChange={e => set({ sort: e.target.value })}>
              <option value="">Most mentions</option>
              <option value="platforms">Most sources</option>
              <option value="name">Name A–Z</option>
            </select>
          </ReportTools>
        </>}
        {!visible.length ? <p>No projects match these filters. Try a different name or source.</p> : <div className="spot-table" data-prior={prior}>
          <div className="spot-row spot-labels" aria-hidden="true">
            <span>Project &amp; sources</span><span>{expanded ? "Daily mentions" : "Mentions"}</span>
            <span>{expanded ? "Total" : "Count"}</span>{prior && <span>Prior 7</span>}
          </div>
          <ol>
            {visible.map(row => {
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
                    {expanded ? <span className="spot-bars" aria-hidden="true">
                      {daily.map((n, i) => <i key={i} title={dates[i] + " · " + n} style={{ height: n / peak * 100 + "%" }} />)}
                    </span> : <span className="spot-share" aria-hidden="true">
                      <i style={{ width: current.length / most * 100 + "%" }} />
                    </span>}
                    <strong>{current.length || "—"}</strong>
                    {prior && <span className="spot-previous">{previous || "—"}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>}
        {!expanded && <div className="spot-footer">
          <span>{visible.length} of {rows.length}</span>
          <ReportLink report="projects">Browse all {rows.length} {rows.length === 1 ? "project" : "projects"}</ReportLink>
        </div>}
        <div className="spot-note">
          {!loading && partial && "Partial coverage. "}We count each project once per post, reply or daily Telegram summary.
        </div>
      </>}
      {selection && <TopicDialog topic={selection} onClose={() => select(null)} />}
    </section>
  );
}
