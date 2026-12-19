import { useState } from "react";
import { editionBreakdown, priceSeries, type AnalysisDay } from "../lib/analysis";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { discussionSummaryCategories as categories } from "../lib/discussion-summary-categories";
import { editionMarket } from "../lib/edition";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import "./analysis-reports.css";

const pulse = "https://pulse.lusocryptolabs.com/";
const digest = pulse + "digest?p=month&lang=en";
const shortDay = (date: string) => formatBriefingDate(date).split(",")[0];
const number = (n: number) => n.toLocaleString("en-US");

export function DeveloperMomentum({ activity }: { activity: DeveloperActivitySnapshot | null }) {
  const month = activity?.month;
  const [list, setList] = useState<"repos" | "contributors">("repos");
  return (
    <section className="analysis-panel developer-momentum">
      <div className="analysis-heading"><h2>Developer Momentum</h2><span>Rolling 30 days</span></div>
      {activity && month ? <>
        <dl className="momentum-totals">
          {(["updates", "projects", "people"] as const).map(key =>
            <div key={key}><dt>{key}</dt><dd>{number(month[key])}</dd></div>)}
        </dl>
        <div className="momentum-options" role="group" aria-label="GitHub activity rankings">
          <button type="button" aria-pressed={list === "repos"} onClick={() => setList("repos")}>Projects</button>
          <button type="button" aria-pressed={list === "contributors"} onClick={() => setList("contributors")}>People</button>
          <span>Updates</span>
        </div>
        <ol className="momentum-ranking">
          {month[list].map(({ name, updates }, i) => {
            const project = list === "repos";
            const [owner, repo] = name.split("/");
            const href = pulse + (project ? "?repo=" : "?person=") + encodeURIComponent(name) + "&lang=en";
            return <li key={name}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {project ? <>{repo} <small>@{owner}</small></> : "@" + name}
              </a>
              <b>{number(updates)}</b>
            </li>;
          })}
        </ol>
        {!month[list].length && <p>No activity ranked in this period.</p>}
      </> : <p>Monthly rankings are unavailable. Check the latest figures on CKB Pulse.</p>}
      <footer className="analysis-footnote">
        <span>Source <a href={digest} target="_blank" rel="noopener noreferrer">CKB Pulse ↗</a></span>
        {month && activity && <time dateTime={activity.asOf}>{shortDay(activity.asOf)} · {activity.asOf.slice(11, 16)} UTC</time>}
      </footer>
    </section>
  );
}

const inks = ["#3c6269", "#ac3c28", "#ab792d", "#486d4a", "#72506a", "#77736b"];
type Period = { dates: readonly string[]; issues: readonly PublishedDiscussionSummary[] };

export function EcosystemBreakdown({ issues, dates }: Period) {
  const rows = editionBreakdown(issues, dates);
  const [picked, choose] = useState("");
  const [topic, open] = useState<TopicSelection | null>(null);
  const selected = rows.find(row => row.date === picked);
  const visible = selected ? [selected] : rows;
  const total = visible.reduce((count, row) => count + (row.stories?.length ?? 0), 0);
  const editions = rows.filter(row => row.stories !== null).length;
  const peak = Math.max(1, ...rows.map(row => row.stories?.length ?? 0));
  return (
    <section className="analysis-panel coverage-mix">
      <div className="analysis-heading"><h2>Ecosystem Breakdown</h2><span>{editions} of {rows.length} editions</span></div>
      <div className="mix-bars" role="group" aria-label="Filter stories by UTC date">
        {rows.map(({ date, stories }) => <button type="button" key={date} disabled={!stories}
          title={shortDay(date) + (stories ? " · " + stories.length + " stories" : " · No classified edition")}
          aria-label={formatBriefingDate(date) + (stories ? ", " + stories.length + " stories" : ", unavailable")}
          aria-pressed={selected?.date === date} onClick={() => choose(date === picked ? "" : date)}>
          {stories && categories.map((label, i) => <i key={label} style={{
            background: inks[i], height: (100 * stories.filter(s => s.category === label).length / peak) + "%",
          }} />)}
        </button>)}
      </div>
      <div className="mix-dates">
        <span>{shortDay(dates[0])}</span>
        <button type="button" disabled={!selected} onClick={() => choose("")}>
          {selected ? shortDay(selected.date) + " · Reset" : total + " stories"}
        </button>
        <span>{shortDay(dates[dates.length - 1])}</span>
      </div>
      <ul className="mix-key">
        {categories.map((name, i) => {
          const days = visible.flatMap(({ date, stories }) => {
            const matches = stories?.filter(s => s.category === name);
            return matches?.length ? [{ date, stories: matches }] : [];
          }).reverse();
          const count = days.reduce((sum, row) => sum + row.stories.length, 0);
          return <li key={name}>
            <button type="button" disabled={!count} aria-haspopup="dialog" onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              open({ name, days, start: visible[0].date, end: visible[visible.length - 1].date });
            }}>
              <i style={{ background: inks[i] }} /><span>{name}</span>
              <strong>{editions ? count : "—"}</strong><small>{total ? Math.round(100 * count / total) + "%" : "—"}</small>
            </button>
          </li>;
        })}
      </ul>
      <footer className="analysis-footnote">Briefing stories, including the lead. Select a category to read its coverage.</footer>
      {topic && <TopicDialog topic={topic} onClose={() => open(null)} />}
    </section>
  );
}

const price = (value: number | null) => value === null ? "—" : "$" + value.toFixed(5);
const net = (value: number | null) => value === null ? "—" : (value > 0 ? "+" : "") + value + " pp";

// Use a common UTC x-axis and independent labelled y-axes. Missing prices
// break the line. Missing estimates never appear as neutral sentiment.
export function PriceSentiment({ dates, history }: { dates: readonly string[]; history: readonly AnalysisDay[] }) {
  const series = priceSeries(dates, history, editionMarket);
  const [picked, choose] = useState("");
  const active = series.find(row => row.date === picked) ?? series[series.length - 1];
  const prices = series.flatMap(row => row.close === null ? [] : [row.close]);
  const max = prices.length ? Math.max(...prices) : 0;
  const min = prices.length ? Math.min(...prices) : 0;
  const step = 100 / dates.length;
  const x = (i: number) => step * (i + .5);
  const y = (value: number) => max === min ? 50 : 92 - 84 * (value - min) / (max - min);
  const curve = series.map(({ close }, i) => close === null ? "" :
    (series[i - 1]?.close != null ? "L" : "M") + x(i) + " " + y(close)).join(" ");
  const label = (row: typeof active) => [formatBriefingDate(row.date), "Close " + price(row.close),
    "Net sentiment " + net(row.balance), row.partial && "Partial coverage"].filter(Boolean).join(" · ");
  return (
    <section className="analysis-panel price-mood">
      <div className="analysis-heading"><h2>Price &amp; Sentiment</h2>
        <a href="https://www.coingecko.com/en/coins/nervos-network/historical_data" target="_blank" rel="noopener noreferrer">CoinGecko ↗</a>
      </div>
      <div className="price-reading" aria-live="polite">
        <time dateTime={active.date}>{formatBriefingDate(active.date)} · UTC</time>
        <span>CKB close <strong>{price(active.close)}</strong></span>
        <span>Net sentiment <strong>{net(active.balance)}</strong></span>
        {active.partial && <small>Partial coverage</small>}
      </div>
      <div className="price-plane">
        <div className="price-scale" aria-hidden="true">
          <span>{prices.length ? price(max) : "—"}</span><span>{min < max && price(min)}</span>
          <span>+100 pp</span><span>0</span><span>−100 pp</span>
        </div>
        <div className="price-plots">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={curve} vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="2" fill="none" />
          </svg>
          <div className="price-targets" role="radiogroup" aria-label="Inspect CKB price and net sentiment by day">
            {series.map(row => <label key={row.date} title={label(row)}>
              <input type="radio" name="price-day" checked={active.date === row.date} aria-label={label(row)}
                onChange={() => choose(row.date)} />
              {row.close !== null && <i className="price-point" style={{top: (y(row.close) / 2) + "%"}} />}
              {row.balance !== null && <i className="price-net" style={{
                background: row.balance === 0 ? "var(--ink)" : row.balance > 0 ? "var(--positive)" : "var(--negative)",
                height: "max(2px, " + (Math.abs(row.balance) / 4) + "%)",
                top: (75 - Math.max(0, row.balance) / 4) + "%",
              }} />}
            </label>)}
          </div>
          <div className="price-dates">{dates.map((date, i) =>
            <span key={date} style={{left:x(i) + "%"}}>{shortDay(date)}</span>
          )}</div>
        </div>
      </div>
      <footer className="analysis-footnote">
        <span>Net sentiment is the positive share minus the negative share, in percentage points.</span>
        <span>{series.filter(row => row.close && row.balance !== null).length} of {series.length} days with both readings</span>
      </footer>
    </section>
  );
}
