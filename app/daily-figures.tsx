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

export function DailyFigures({ end, days, items, issues, available, loading, partialTelegram, history }: {
  end: string; days: AnalysisWindow; items: readonly Topic[]; issues: readonly PublishedDiscussionSummary[];
  available: readonly SourceId[]; loading: boolean; partialTelegram: readonly string[]; history: AnalysisDay[];
}) {
  const { get, set } = useAnalysisControls();
  const group = (Object.keys(groups) as (keyof typeof groups)[]).find(key => key === get("metric")) ?? "discussion";
  const fields: readonly Metric[] = groups[group].fields;
  const sort = fields.find(key => key === get("sort")) ?? "date";
  const asc = get("dir") === "asc";
  const sortBy = (key: string, ascending: boolean) => set({ sort: key === "date" ? "" : key, dir: ascending ? "asc" : "" });
  const activity = activityDays(items, telegramSummaries, end, days, issues);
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

  return <section className="analysis-panel figures" aria-label="Compare days">
    <div className="figures-groups" role="group" aria-label="Figures by subject">
      {Object.entries(groups).map(([id, { name }]) => <button key={id} type="button"
        aria-pressed={group === id} onClick={() => set({ metric: id === "discussion" ? "" : id, sort: "", dir: "" })}>
        {name}
      </button>)}
    </div>
    <p className="report-intro">
      {group === "discussion" ? "Talk topics and replies are counted on the day each was posted."
        : group === "telegram" ? "Distinct users are counted once per day across groups. Coverage changed to three groups on " + formatBriefingDate(analysisStart) + "."
        : group === "coverage" ? "Each briefing story counts once under its Ecosystem Breakdown category, including the lead story."
        : "Net mood is positive minus negative in percentage points. Comparable mood data starts on " + formatBriefingDate(analysisStart) + "."}
      {" "}A dash means no data. Linked dates open the daily briefing.
    </p>
    {group === "discussion" && loading ? <p role="status">Loading daily activity…</p> : <>
      {!activity[0].snapshot && group === "discussion" && <p className="activity-note">The oldest day may have partial coverage.</p>}
      {group === "discussion" && available.filter(s => s !== "telegram").length < 3 &&
        <p className="activity-note">Some sources have partial coverage.</p>}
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
        <tbody>{rows.map(({ date, issue, values, note }) => <tr key={date}>
          <th scope="row">{issue ? <a href={archive.href(issue)} target="_blank" rel="noopener noreferrer">
            {formatBriefingDate(date)} ↗<span className="sr-only"> Open briefing in a new tab</span>
          </a> : formatBriefingDate(date)}
          {note && <small>{note}</small>}</th>
          {fields.slice(1).map(key => <td key={key} data-label={labels[key]}>{valueLabel(key, values[key])}</td>)}
        </tr>)}</tbody>
      </table>
    </>}
  </section>;
}
