import { useState, type ReactNode } from "react";
import { activityDays } from "../lib/analysis-activity";
import { analysisStart, editionBreakdown, priceSeries, type AnalysisDay, type AnalysisWindow } from "../lib/analysis";
import { briefingArchive } from "../lib/briefing-archive";
import { compareFigures } from "../lib/analysis-navigation";
import type { SourceId, Topic } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { discussionSummaryCategories as categories } from "../lib/discussion-summary-categories";
import { editionMarket } from "../lib/edition";
import { telegramSummaries } from "../lib/today-content";
import { AnalysisHelp } from "./analysis-help";
import { useAnalysisControls } from "./analysis-navigation";
import "./daily-figures.css";

const labels = {
  date: "Date (UTC)", x: "X posts", topics: "Talk topics", replies: "Talk replies", reddit: "Reddit posts",
  protocol: "Protocol", apps: "Apps", funding: "Funding", community: "Community", security: "Security", other: "Others",
  telegram: "Messages", people: "Distinct users", average: "Per user",
  price: "CKB (USD)", positive: "Positive", neutral: "Neutral", negative: "Negative", balance: "Net mood",
};
type Metric = keyof typeof labels;
const groups = {
  discussion: { name: "Discussions", fields: ["date", "x", "topics", "replies", "reddit"] },
  telegram: { name: "Telegram", fields: ["date", "telegram", "people", "average"] },
  coverage: { name: "Coverage", fields: ["date", "protocol", "apps", "funding", "community", "security", "other"] },
  mood: { name: "Price & mood", fields: ["date", "price", "positive", "neutral", "negative", "balance"] },
} as const;

function valueLabel(key: Metric, value: number | null) {
  if (value === null) return "—";
  if (key === "price") return "$" + value.toFixed(5);
  if (key === "average") return value.toFixed(2);
  if (key === "balance") return (value > 0 ? "+" : "") + value + " pp";
  if (["positive", "negative", "neutral"].includes(key)) return value + "%";
  return value.toLocaleString("en-US");
}

function MissingDates({ from, to, count, columns, children }: {
  from: string; to: string; count: number; columns: number; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return <>
    <tr className="figures-gap">
      <td colSpan={columns}>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <span>{formatBriefingDate(from)} – {formatBriefingDate(to)}</span>
          <small>{count} days without data</small>
          <strong>{expanded ? "Hide dates" : "Show dates"} <span aria-hidden="true">{expanded ? "−" : "+"}</span></strong>
        </button>
      </td>
    </tr>
    {expanded && children}
  </>;
}

export function DailyFigures({ end, days, items, issues, available, redditSearchedDays, loading, partialTelegram, history }: {
  end: string; days: AnalysisWindow; items: readonly Topic[]; issues: readonly PublishedDiscussionSummary[];
  redditSearchedDays?: readonly string[];
  available: readonly SourceId[]; loading: boolean; partialTelegram: readonly string[]; history: AnalysisDay[];
}) {
  const { get, set } = useAnalysisControls();
  const group = (Object.keys(groups) as (keyof typeof groups)[]).find(key => key === get("metric")) ?? "discussion";
  const fields: readonly Metric[] = groups[group].fields;
  const sort = fields.find(key => key === get("sort")) ?? "date";
  const asc = get("dir") === "asc";
  const sortBy = (key: string, ascending: boolean) => set({ sort: key === "date" ? "" : key, dir: ascending ? "asc" : "" });
  const activity = activityDays(items, telegramSummaries, end, days, issues, available.includes("reddit"), redditSearchedDays);
  const dates = activity.map(day => day.date);
  const prices = priceSeries(dates, history, editionMarket);
  const coverage = editionBreakdown(issues, dates);
  const archive = briefingArchive(issues);
  const rows = activity.map(({ date, counts, topics, replies, participants, estimated, snapshot }, i) => {
    const { close, balance, partial } = prices[i];
    const mood = history.find(day => day.date === date)?.mood;
    const { stories, issueDay } = coverage[i];
    const [protocol, apps, funding, community, security, other] = categories.map(category =>
      stories?.filter(story => story.category === category).length ?? null);
    const hasTalk = counts["nervos-talk"] !== null;
    const values = {
      date: Date.parse(date), x: counts.x, topics: hasTalk || snapshot ? topics : null,
      replies: hasTalk && (!snapshot?.repliesPartial || replies > 0) ? replies : null,
      reddit: counts.reddit, telegram: counts.telegram, people: participants,
      average: participants && counts.telegram !== null ? counts.telegram / participants : null,
      protocol, apps, funding, community, security, other,
      price: close, positive: mood?.positive ?? null, neutral: mood?.neutral ?? null, negative: mood?.negative ?? null, balance,
    };
    const note = group === "telegram" && partialTelegram.includes(date) ? "Partial coverage"
      : group === "mood" && mood && partial ? "Partial mood"
      : group === "discussion" ? [snapshot?.repliesPartial && "Partial replies", snapshot?.redditPartial && "Partial Reddit",
        estimated && "Reddit date estimated"].filter(Boolean).join(" · ") : "";
    return { date, values, issue: issueDay, note };
  }).sort((a, b) => compareFigures(a.values[sort], b.values[sort], asc) || b.values.date - a.values.date);

  // Use the whole window for each scale so sorting never changes the lengths.
  const scales = new Map(fields.slice(1).map(key => [
    key, group === "mood" ? 100 : Math.max(1, ...rows.map(({ values }) => values[key] ?? 0)),
  ]));
  const pending = group === "discussion" && loading;
  const incompleteSources = !loading && available.filter(s => s !== "telegram").length < 3;
  const markDays = (group === "mood" || group === "telegram") && rows.some(row => row.note);
  const partial = markDays || (group === "discussion" && (incompleteSources || !activity[0].snapshot));
  const context = {
    discussion: {
      label: partial ? "Partial coverage" : "Nervos Talk",
      detail: [
        "Talk topics and replies are counted separately, each on its own posting date.",
        "For Reddit, zero means no threads were recorded. A dash means the count is unknown.",
        incompleteSources && "Some sources have partial coverage.",
        !activity[0].snapshot && "The oldest day may be incomplete.",
      ].filter(Boolean).join(" "),
    },
    telegram: {
      label: "Distinct users",
      detail: "Each user counts once per UTC day across all groups. Three groups have been tracked since " + formatBriefingDate(analysisStart) + ".",
    },
    coverage: {
      label: "Story counts",
      detail: "Each column counts briefing stories in that category, including the lead story.",
    },
    mood: {
      label: "Net mood",
      detail: "The positive share minus the negative share, in percentage points (pp). Figures are comparable from " + formatBriefingDate(analysisStart) + ".",
    },
  }[group];
  // Group only adjacent missing calendar dates in the current sort order.
  // A measured zero or partial reading always gets a row of its own.
  const runs: { missing: boolean; days: typeof rows }[] = [];
  for (const row of rows) {
    const missing = fields.slice(1).every(key => row.values[key] === null);
    const last = runs.at(-1);
    const previous = last?.days.at(-1);
    if (last && last.missing === missing && previous &&
        (!missing || Math.abs(previous.values.date - row.values.date) === 86_400_000)) last.days.push(row);
    else runs.push({ missing, days: [row] });
  }

  function renderRow({ date, issue, values, note }: typeof rows[number]) {
    return <tr key={date}>
      <th scope="row">{issue ? <a href={archive.href(issue)} target="_blank" rel="noopener noreferrer">
        {formatBriefingDate(date)} <span aria-hidden="true">↗</span><span className="sr-only"> Open briefing in a new tab</span>
      </a> : formatBriefingDate(date)}
      {note && (markDays
        ? <span className="figures-mark" title={note}><span className="sr-only">{note}</span></span>
        : <small>{note}</small>)}</th>
      {fields.slice(1).map(key => {
        const value = values[key];
        return <td key={key} data-label={labels[key]} data-metric={key} data-empty={value === null}>
          <span className="figure-cell">
            {value !== null && key !== "price" && key !== "balance" && <span className="figure-line" aria-hidden="true">
              <i style={{ width: (100 * value / (scales.get(key) ?? 1)) + "%" }} />
            </span>}
            <span>{valueLabel(key, value)}</span>
          </span>
        </td>;
      })}
    </tr>;
  }
  return <section className="analysis-panel figures" data-group={group} aria-label="Compare days">
    <div className="figures-tools">
      <div className="figures-groups" role="group" aria-label="Figures by subject">
        {Object.entries(groups).map(([id, { name }]) => <button key={id} type="button"
          aria-pressed={group === id} onClick={() => set({ metric: id === "discussion" ? "" : id, sort: "", dir: "" })}>
          {name}
        </button>)}
      </div>
      {pending ? <span role="status">Loading discussions…</span> : <span className={partial ? "analysis-flag" : undefined}>
        {markDays ? "Partial coverage" : context.label}
        <AnalysisHelp label={"About " + context.label}>
          {markDays && "A dot beside a date marks incomplete coverage for that day. "}{context.detail}
        </AnalysisHelp>
      </span>}
    </div>
    {(!pending || runs.some(run => !run.missing)) && <>
      <div className="figures-sort">
        <label>Sort by <select value={sort} onChange={e => sortBy(e.target.value, false)}>
          {fields.map(key => <option value={key} key={key}>{labels[key]}</option>)}
        </select></label>
        <button type="button" onClick={() => sortBy(sort, !asc)}>{sort === "date"
          ? (asc ? "Oldest first ↑" : "Newest first ↓") : (asc ? "Lowest first ↑" : "Highest first ↓")}</button>
      </div>
      <table>
        <caption className="sr-only">{groups[group].name} by UTC day</caption>
        <thead><tr>{fields.map(key => <th scope="col" key={key}
          aria-sort={key === sort ? asc ? "ascending" : "descending" : undefined}>
          <button type="button" onClick={() => sortBy(key, key === sort && !asc)}>
            {labels[key]} <span aria-hidden="true">{key !== sort ? "↕" : asc ? "↑" : "↓"}</span>
          </button>
        </th>)}</tr></thead>
        <tbody>{runs.map(({ missing, days }) => {
          if (!missing || days.length < 3 || pending) return days.map(renderRow);
          const [from, to] = [days[0].date, days[days.length - 1].date].sort();
          return <MissingDates key={group + from + to} from={from} to={to} count={days.length} columns={fields.length}>
            {days.map(renderRow)}
          </MissingDates>;
        })}</tbody>
      </table>
    </>}
  </section>;
}
