import { ShareButton, useSharePanel } from "./analysis-share";
import { useId, useState } from "react";
import { editionBreakdown, priceSeries, type AnalysisDay } from "../lib/analysis";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { DeveloperActivitySnapshot, PulseMonth } from "../lib/developer-activity";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { discussionSummaryCategories as categories } from "../lib/discussion-summary-categories";
import { editionMarket } from "../lib/edition";
import { AnalysisHelp } from "./analysis-help";
import { ReportLink, useAnalysisControls } from "./analysis-navigation";
import { scrubDays } from "./chart-selection";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import "./analysis-reports.css";

const pulse = "https://pulse.lusocryptolabs.com/";
const digest = pulse + "digest?p=month&lang=en";
const shortDay = (date: string) => formatBriefingDate(date).split(",")[0];
const number = (n: number) => n.toLocaleString("en-US");

function MomentumRanking({ ranking, list, peak }: {
  ranking: PulseMonth["repos"];
  list: "repos" | "contributors";
  peak: number;
}) {
  const project = list === "repos";
  const label = project ? "Active projects" : "Active people";
  return <div className="momentum-board">
    <div className="momentum-labels">
      <h3>{label}</h3>
      <span>Updates</span>
    </div>
    {ranking.length ? <ol className="momentum-ranking" data-list={list} aria-label={label}>
      {ranking.map(({ name, updates }, i) => {
        const [owner, repo] = name.split("/");
        const href = pulse + (project ? "?repo=" : "?person=") + encodeURIComponent(name) + "&lang=en";
        return <li key={name}>
          <a href={href} target="_blank" rel="noopener noreferrer">
            <span className="momentum-rank" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
            <span className="momentum-name">{project ? <>{repo} <small>@{owner}</small></> : "@" + name}</span>
            <span className="momentum-track" aria-hidden="true"><i style={{ width: 100 * updates / peak + "%" }} /></span>
            <b>{number(updates)}<span className="sr-only"> updates on CKB Pulse (opens in a new tab)</span></b>
          </a>
        </li>;
      })}
    </ol> : <p>No activity ranked in this period.</p>}
  </div>;
}

export function DeveloperMomentum({ activity }: { activity: DeveloperActivitySnapshot | null }) {
  const month = activity?.month;
  useSharePanel("developers", () => ({ month: month ?? null, asOf: activity?.asOf ?? "" }));
  const peak = month ? Math.max(1, ...month.repos.concat(month.contributors).map(row => row.updates)) : 1;
  return (
    <section className="analysis-panel developer-momentum" id="analysis-developers">
      <div className="analysis-heading"><h2>Developer Momentum<AnalysisHelp label="About Developer Momentum" href="/?view=methodology#analysis">
        CKB Pulse ranks public GitHub activity over a rolling 30 days, including commits, pull requests, reviews and comments.
      </AnalysisHelp>{month && <ShareButton target="developers" />}</h2><span>Rolling 30 days</span></div>
      {activity && month ? <>
        <dl className="momentum-totals">
          {(["updates", "projects", "people"] as const).map(key =>
            <div key={key}><dt>{key === "updates" ? "GitHub updates" : key === "projects" ? "Projects" : "People"}</dt>
              <dd>{number(month[key])}</dd></div>)}
        </dl>
        <div className="momentum-boards">
          <MomentumRanking list="repos" ranking={month.repos} peak={peak} />
          <MomentumRanking list="contributors" ranking={month.contributors} peak={peak} />
        </div>
      </> : <p>Monthly rankings are unavailable. Check the latest figures on CKB Pulse.</p>}
      <footer className="analysis-footnote">
        <span>Source <a href={digest} target="_blank" rel="noopener noreferrer">CKB Pulse ↗</a></span>
        {month && activity && <time dateTime={activity.asOf}>{shortDay(activity.asOf)} · {activity.asOf.slice(11, 16)} UTC</time>}
      </footer>
    </section>
  );
}

const inks = ["#526e83", "#277565", "#bd533b", "#bf8f47", "#795776", "#716e60"];
type Period = { dates: readonly string[]; issues: readonly PublishedDiscussionSummary[] };
const storyCount = (count: number) => number(count) + (count === 1 ? " story" : " stories");

// Both charts keep a calendar axis. Short timelines only need a few ticks.
function DateTicks({ rows }: { rows: readonly { date: string }[] }) {
  const intervals = Math.min(4, rows.length - 1);
  return <div className="report-date-ticks" aria-hidden="true">
    {Array.from({ length: intervals + 1 }, (_, i) => {
      const index = intervals ? Math.round(i * (rows.length - 1) / intervals) : 0;
      return <time key={rows[index].date} style={{ left: 100 * (index + .5) / rows.length + "%" }}>
        {shortDay(rows[index].date)}
      </time>;
    })}
  </div>;
}

export function EcosystemBreakdown({ issues, dates }: Period) {
  // Trim only the empty margins. Gaps between published days stay selectable.
  const rows = editionBreakdown(issues, dates);
  const editions = rows.filter(row => row.stories !== null);
  const timeline = rows.slice(rows.findIndex(row => row.stories !== null), rows.findLastIndex(row => row.stories !== null) + 1);
  const group = useId();
  const { get } = useAnalysisControls();
  const [picked, choose] = useState(() => get("coverageDate"));
  const [topic, open] = useState<TopicSelection | null>(null);
  const [highlight, highlightCategory] = useState<number | null>(null);
  const selected = timeline.find(row => row.date === picked);
  const missing = selected?.stories === null;
  const visible = selected ? [selected] : editions;
  useSharePanel("coverage", () => ({
    start: visible[0]?.date ?? "", end: visible.at(-1)?.date ?? "", editions: missing ? 0 : visible.length,
    selected: selected?.date,
    timeline: (selected ? [selected] : timeline).map(({ stories }) =>
      stories ? categories.map(category => stories.filter(story => story.category === category).length) : null),
    categories: categories.map((name, i) => ({
      name, color: inks[i], count: visible.reduce((sum, row) =>
        sum + (row.stories?.filter(story => story.category === name).length ?? 0), 0),
    })),
  }));
  const total = visible.reduce((count, row) => count + (row.stories?.length ?? 0), 0);
  const peak = Math.max(1, ...editions.map(row => row.stories?.length ?? 0));
  const range = editions.length > 1 ? shortDay(editions[0].date) + " – " + shortDay(editions[editions.length - 1].date)
    : editions.length ? formatBriefingDate(editions[0].date) : "";
  return (
    <section className="analysis-panel coverage-mix">
      <div className="analysis-heading">
        <h2>Ecosystem Breakdown<AnalysisHelp label="About Ecosystem Breakdown" href="/?view=methodology#analysis">
          Each briefing story counts once, including the lead. Select a bar for one day or a category to read its stories.
          {timeline.length > editions.length && " Gaps mark days without a categorized briefing."}
        </AnalysisHelp></h2>
        {selected ? <time dateTime={selected.date}>{formatBriefingDate(selected.date)}</time> : <span>{range}</span>}
      </div>
      {editions.length ? <>
        <div className="mix-overview">
          <span role="status"><strong>{missing ? "No data" : storyCount(total)}</strong>
            {selected ? " on " + shortDay(selected.date) : " across " + editions.length + (editions.length === 1 ? " briefing" : " briefings")}
          </span>
          {selected ? <button type="button" onClick={() => choose("")}>All briefings</button>
            : null}
        </div>
        <div className="mix-bars" role="radiogroup" aria-label="Filter stories by UTC date"
          data-dense={timeline.length > 12} onPointerMove={scrubDays(timeline, choose)}
          onKeyDown={event => { if (event.key === "Escape") choose(""); }}>
          {timeline.map(({ date, stories }) => {
            const desc = formatBriefingDate(date) + " · " + (stories ? storyCount(stories.length) : "No categorized briefing");
            return <label key={date} title={desc}>
              <input type="radio" name={group} value={date} aria-label={desc}
                checked={selected?.date === date} onChange={() => choose(date)} />
              <span className="mix-column" aria-hidden="true" data-gap={!stories}>
                {stories && categories.map((label, i) => <i key={label} data-muted={highlight !== null && highlight !== i} style={{
                  background: inks[i], height: (100 * stories.filter(s => s.category === label).length / peak) + "%",
                }} />)}
                <b>{stories?.length ?? "—"}</b>
              </span>
              {timeline.length <= 6 && <time aria-hidden="true">{shortDay(date)}</time>}
            </label>;
          })}
        </div>
        {timeline.length > 6 && <DateTicks rows={timeline} />}
        <div className="mix-key-heading"><span>Category</span><span>Stories</span><span>Share</span></div>
        <ul className="mix-key">
          {categories.map((name, i) => {
            const days = visible.flatMap(({ date, stories }) => {
              const matches = stories?.filter(s => s.category === name);
              return matches?.length ? [{ date, stories: matches }] : [];
            }).reverse();
            const count = days.reduce((sum, row) => sum + row.stories.length, 0);
            return <li key={name}>
              <button type="button" disabled={!count} aria-haspopup="dialog"
                onMouseEnter={() => { if (count) highlightCategory(i); }} onMouseLeave={() => highlightCategory(null)}
                onFocus={() => highlightCategory(i)} onBlur={() => highlightCategory(null)} onClick={event => {
                event.currentTarget.focus({ preventScroll: true });
                highlightCategory(null);
                open({ name, days, start: visible[0].date, end: visible[visible.length - 1].date });
              }}>
                <i style={{ background: inks[i] }} /><span>{name}</span>
                <strong>{missing ? "—" : count}<span className="sr-only"> {count === 1 ? "story" : "stories"}</span></strong>
                <small>{total ? Math.round(100 * count / total) + "%" : "—"}</small>
              </button>
            </li>;
          })}
        </ul>
        {missing && <p className="analysis-footnote">No categorized briefing for this day.</p>}
      </> : <p>No briefings with categories are available for these dates.</p>}
      <ReportLink report="daily" metric="coverage">Daily coverage</ReportLink>
      {topic && <TopicDialog topic={topic} onClose={() => open(null)} />}
    </section>
  );
}

const price = (value: number | null) => value === null ? "No data" : "$" + value.toFixed(5);
const net = (value: number | null) => value === null ? "No data" : (value > 0 ? "+" : "") + value + " pp";
const tone = (value: number) => value > 0 ? "var(--positive)" : value < 0 ? "var(--negative)" : "var(--ink)";

// Stop both the line and the tint at gaps. A single observation is a point.
function pricePaths(series: { close: number | null }[], y: (value: number) => number) {
  const segments: string[] = [];
  const areas: string[] = [];
  const x = (i: number) => (i + .5) * 100 / series.length;
  let start = 0, path = "";
  series.forEach(({ close }, i) => {
    if (close === null) return;
    if (!path) start = i;
    path += (i === start ? "M" : "L") + x(i) + " " + y(close);
    if (series[i + 1]?.close == null) {
      segments.push(path);
      areas.push(path + "L" + x(i) + " 100L" + x(start) + " 100Z");
      path = "";
    }
  });
  return { line: segments.join(" "), area: areas.join(" ") };
}

export function PriceSentiment({ dates, history }: { dates: readonly string[]; history: readonly AnalysisDay[] }) {
  const group = useId();
  const series = priceSeries(dates, history, editionMarket);
  const { get } = useAnalysisControls();
  const [picked, choose] = useState(() => get("priceDate"));
  const active = series.find(row => row.date === picked) ?? series[series.length - 1];
  useSharePanel("price", () => ({ rows: series, selected: active?.date ?? "" }));
  const mood = history.find(row => row.date === active?.date)?.mood;
  const readings = series.filter(row => row.balance !== null);
  const prices = series.flatMap(row => row.close === null ? [] : [row.close]);
  const max = prices.length ? Math.max(...prices) : 0;
  const min = prices.length ? Math.min(...prices) : 0;
  const y = (value: number) => max === min ? 50 : 95 - 90 * (value - min) / (max - min);
  const ticks = max === min ? [max] : [max, (max + min) / 2, min];
  const paths = pricePaths(series, y);
  const showBars = readings.length > 1;
  const extent = Math.max(10, ...series.map(row => Math.abs(row.balance ?? 0)));
  const limit = Math.ceil(extent / 10) * 10;
  const label = (row: typeof active) => [formatBriefingDate(row.date), "Close " + (row.close === null ? "unavailable" : price(row.close)),
    "Net sentiment " + (row.balance === null ? "unavailable" : row.balance + " percentage points"),
    row.balance !== null && row.partial && "Partial coverage"].filter(Boolean).join(" · ");
  return (
    <section className="analysis-panel price-mood" id="analysis-price">
      <div className="analysis-heading"><h2>Price &amp; Sentiment<AnalysisHelp label="About Price and Sentiment" href="/?view=methodology#analysis">
          The line tracks CKB’s daily close in USD. The bars show the positive share minus the negative share in percentage points.
          The shaded pattern marks dates without a comparable mood estimate.
        </AnalysisHelp>{(prices.length > 0 || readings.length > 0) && <ShareButton target="price" />}</h2>
        {active && <time dateTime={active.date} aria-live="polite">{formatBriefingDate(active.date)}</time>}
      </div>
      {active && (prices.length || readings.length) ? <>
        <div className="price-reading" aria-live="polite">
          <div>CKB close (USD) <strong>{price(active.close)}</strong></div>
          <div>Net sentiment <strong style={{ color: active.balance === null ? undefined : tone(active.balance) }}>
            {net(active.balance)}</strong></div>
          <div className="price-detail">
            {mood ? <>
              <span>{mood.positive}% positive − {mood.negative}% negative</span>
              {active.partial && <small className="analysis-flag">Partial coverage</small>}
            </> : "No comparable mood estimate."}
          </div>
          <a href="https://www.coingecko.com/en/coins/nervos-network/historical_data" target="_blank" rel="noopener noreferrer">CoinGecko ↗</a>
        </div>
        <div className="price-plane" data-bars={showBars} data-prices={!!prices.length}>
          <div className="price-plots">
            {prices.length ? <>
              {ticks.map(tick => <span className="price-rule" key={tick} aria-hidden="true" style={{ top: y(tick) + "%" }}>
                <span>{price(tick)}</span>
              </span>)}
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={paths.area} fill="currentColor" fillOpacity=".09" />
                <path d={paths.line} vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="2.3" fill="none" />
              </svg>
            </> : <span className="price-unavailable">No closing prices available</span>}
          </div>
          {showBars && <div className="price-balance" aria-hidden="true">
            {["+" + limit + " pp", "0", "−" + limit + " pp"].map((text, i) => <span key={text} className="price-rule" style={{ top: i * 50 + "%" }}>
              <span>{text}</span>
            </span>)}
          </div>}
          <div className="price-targets" role="radiogroup" aria-label="Inspect CKB price and net sentiment by day"
            onPointerMove={scrubDays(series, choose)}>
            {series.map(row => <label key={row.date} title={label(row)}>
              <input type="radio" name={group} value={row.date} checked={active.date === row.date} aria-label={label(row)}
                onChange={() => choose(row.date)} />
              {row.close !== null && <span className="price-point-layer"><i className="price-point" style={{ top: y(row.close) + "%" }} /></span>}
              {showBars && <span className="price-net-layer" data-missing={row.balance === null}>
                {row.balance !== null && <i className="price-net" style={{
                  background: tone(row.balance), height: "max(2px, " + Math.abs(row.balance) * 50 / limit + "%)",
                  top: (50 - Math.max(0, row.balance) * 50 / limit) + "%",
                }} />}
              </span>}
            </label>)}
          </div>
          <DateTicks rows={series} />
        </div>
        <footer className="analysis-footnote">
          <ReportLink report="daily" metric="mood">Daily price and mood</ReportLink>
          <span className="price-coverage" data-gaps={showBars && readings.length < series.length}>
            {showBars && readings.length < series.length ? (series.length - readings.length) + " days without comparable mood data"
              : readings.length === 1 ? "Mood available only on " + shortDay(readings[0].date)
              : readings.filter(row => row.close !== null).length + " days with both readings"}
          </span>
        </footer>
      </> : <p>No price or sentiment readings are available for these dates.</p>}
      {!prices.length && !readings.length && <ReportLink report="daily" metric="mood">Daily price and mood</ReportLink>}
    </section>
  );
}
