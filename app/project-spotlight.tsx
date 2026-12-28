import { ShareButton, useSharePanel } from "./analysis-share";
import { useMemo, useState } from "react";
import { sourceLabels, type SourceId, type Topic } from "../lib/briefing";
import type { AnalysisWindow } from "../lib/analysis";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { ReportLink, ReportTools, useAnalysisControls } from "./analysis-navigation";
import { AnalysisHelp } from "./analysis-help";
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
const shortDate = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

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
  const calendar = dates.map(date => shortDate.format(Date.parse(date)));
  useSharePanel("projects", () => ({
    partial, days, rows: visible.map(({ name, current, daily, platforms }) => ({
      name, daily, total: current.length, sources: platforms.map(id => sourceLabels[id]).join(" · ") || "Briefing only",
    })),
  }));
  return (
    <section className="analysis-panel project-spotlight" id="analysis-projects" aria-label="Project Spotlight">
      {!expanded && <div className="analysis-heading">
        <h2>Project Spotlight<AnalysisHelp label="About Project Spotlight" href="/?view=methodology#analysis">
          We check for new projects daily and count earlier mentions in the same {days}-day window. Each post, reply or daily Telegram summary counts once per project. Open a project to see its sources.
        </AnalysisHelp>{!!rows.length && <ShareButton target="projects" />}</h2>
        <span>{days}-day mentions</span>
      </div>}
      {loading && <p className="report-intro" role="status">Loading mentions…</p>}
      {!rows.length ? !loading && (
        <p>No matching project names in the available records.</p>
      ) : <>
        {expanded && <>
          <ReportTools placeholder="Search projects" searchLabel="Search project names or aliases" count={visible.length} total={rows.length}
            note={!loading && partial && <span className="analysis-flag">Partial coverage</span>}
            noun="projects" active={!!(platform || sort)} onReset={() => set({ q: "", platform: "", sort: "" })}>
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
        {!visible.length ? <p>No projects match these filters.</p> : <div className="spot-table" data-prior={prior}>
          <div className="spot-row spot-labels" aria-hidden="true">
            {expanded ? <>
              <span>Project</span><span className="spot-platforms">Sources</span>
              <span className="spot-axis"><span>{calendar[0]}</span><b>Daily mentions</b><span>{calendar.at(-1)}</span></span>
              <span>Total</span>
            </> : <><span>Project &amp; sources</span><span>Mentions</span><span>Total</span></>}
            {prior && <span>Prior 7</span>}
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
                    <span className="spot-name"><span>{name}</span>{!expanded && <small>{sources}</small>}</span>
                    {expanded && <span className="spot-platforms">{sources}</span>}
                    {expanded ? <span className="spot-bars" aria-hidden="true">
                      {daily.map((n, i) => <i key={i} data-hint={calendar[i] + " · " + n} style={{ "--daily": n / peak * 100 + "%" } as React.CSSProperties} />)}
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
          <span>{!loading && partial && <span className="analysis-flag">Partial coverage</span>}</span>
          <ReportLink report="projects">Browse all {rows.length} {rows.length === 1 ? "project" : "projects"}</ReportLink>
        </div>}
      </>}
      {selection && <TopicDialog topic={selection} onClose={() => select(null)} />}
    </section>
  );
}
