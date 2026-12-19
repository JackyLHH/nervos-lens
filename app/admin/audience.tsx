"use client";

import { useState } from "react";
import type { AudienceRow } from "../../lib/audience-store";
import "./audience.css";

const sectionLabels: Record<string, string> = {
  today: "Nervos Today", feed: "All sources", x: "X", "nervos-talk": "Nervos Talk",
  reddit: "Reddit", telegram: "Telegram", analysis: "Analysis", digest: "Daily Briefing Archive", issue: "Individual briefings",
  event: "Event details", methodology: "Methodology",
};
const date = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" });
const number = new Intl.NumberFormat("en-US");
const dayMs = 86_400_000;

function duration(row: { activeMs: number; measured: number }) {
  if (!row.measured) return "—";
  const seconds = Math.round(row.activeMs / row.measured / 1000);
  if (seconds < 60) return seconds === 0 && row.activeMs > 0 ? "<1s" : seconds + "s";
  return Math.floor(seconds / 60) + "m " + String(seconds % 60).padStart(2, "0") + "s";
}

function exportReport(rows: AudienceRow[], today: string, days: number) {
  // Allow only known section identifiers, ISO days and numbers in spreadsheet cells.
  const lines = ["date_utc,section,views,estimated_daily_visitors,measured_views,active_ms,avg_seconds_per_measured_page,avg_seconds_per_visitor,pdf_clicks,jpg_clicks,markdown_clicks,post_on_x_clicks,original_link_clicks"];
  for (const row of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.day) || (row.section !== "all" && !Object.hasOwn(sectionLabels, row.section))) continue;
    const metrics = [row.views, row.section === "all" ? row.visitors : null, row.measured, row.activeMs,
      row.measured ? Math.round(row.activeMs / row.measured) / 1000 : null,
      row.section === "all" && row.visitors && row.measured ? Math.round(row.activeMs / row.visitors) / 1000 : null,
      row.pdf, row.jpg, row.markdown, row.shareX, row.originals];
    lines.push([row.day, row.section, ...metrics.map(value => Number.isFinite(value) ? value : "")].join(","));
  }
  const file = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `nervos-lens-analytics-${today}-${days}d.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Report({ rows, today }: { rows: AudienceRow[]; today: string }) {
  const [days, setDays] = useState(7);
  const since = new Date(Date.parse(today) - (days - 1) * dayMs).toISOString().slice(0, 10);
  const range = rows.filter(row => row.day >= since && row.day <= today).sort((a, b) => b.day.localeCompare(a.day));
  const daily = range.filter(row => row.section === "all");
  const current = daily.find(row => row.day === today);
  const sum = (key: "views" | "pdf" | "jpg" | "markdown" | "shareX" | "originals") =>
    daily.reduce((total, row) => total + row[key], 0);
  const sections = new Map<string, { views: number; measured: number; activeMs: number }>();
  for (const row of range) {
    if (!Object.hasOwn(sectionLabels, row.section)) continue;
    const section = sections.get(row.section) ?? { views: 0, measured: 0, activeMs: 0 };
    section.views += row.views;
    section.measured += row.measured;
    section.activeMs += row.activeMs;
    sections.set(row.section, section);
  }
  const ranking = [...sections].sort(([, a], [, b]) => b.views - a.views);
  const maxViews = Math.max(1, ...daily.map(row => row.views));
  const actions = [
    ["Download PDF", "pdf"], ["Download JPG", "jpg"], ["Download Markdown", "markdown"],
    ["Post on X", "shareX"], ["Open original", "originals"],
  ] as const;

  return (
    <>
      <h2 className="audience-date">Today · <time dateTime={today}>{date.format(Date.parse(today))}</time> UTC</h2>
      <dl className="audience-today">
        <div><dt>Page views</dt><dd>{current ? number.format(current.views) : "—"}</dd></div>
        <div><dt>Est. unique visitors</dt><dd>{current ? number.format(current.visitors) : "—"}</dd></div>
        <div><dt>Avg. active time per page</dt><dd>{current ? duration(current) : "—"}</dd></div>
        <div><dt>Download clicks</dt><dd>{current ? number.format(current.pdf + current.jpg + current.markdown) : "—"}</dd></div>
      </dl>
      <div className="audience-toolbar">
        <div role="group" aria-label="Reporting period">
          {[7, 30, 365].map(value => (
            <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)}>{value} days</button>
          ))}
        </div>
        <button type="button" disabled={!daily.length} onClick={() => exportReport(range, today, days)}>Download CSV ↓</button>
      </div>
      {!daily.length ? (
        <p className="audience-empty" role="status">No page views recorded in this period. Counts appear as readers visit the site.</p>
      ) : (
        <>
          <div className="audience-period">
            <h2>Daily traffic</h2>
            <span aria-live="polite">{number.format(sum("views"))} views · {daily.length} {daily.length === 1 ? "day" : "days"} with data</span>
          </div>
          <div className="audience-scroll" tabIndex={0} role="region" aria-label="Traffic by UTC date">
            <table>
              <thead><tr>
                <th scope="col">Date (UTC)</th><th scope="col">Views</th><th scope="col">Est. visitors</th>
                <th scope="col">Time / page</th><th scope="col">Time / visitor</th><th scope="col">Measured views</th>
                <th scope="col">Downloads</th><th scope="col">Original clicks</th><th scope="col">Post on X clicks</th>
              </tr></thead>
              <tbody>{daily.map(row => (
                <tr key={row.day}>
                  <th scope="row"><time dateTime={row.day}>{date.format(Date.parse(row.day))}</time></th>
                  <td><span className="audience-bar" style={{ width: (100 * row.views / maxViews) + "%" }} />{number.format(row.views)}</td>
                  <td>{number.format(row.visitors)}</td><td>{duration(row)}</td>
                  <td>{row.measured ? duration({ activeMs: row.activeMs, measured: row.visitors }) : "—"}</td>
                  <td>{number.format(row.measured)}</td>
                  <td>{number.format(row.pdf + row.jpg + row.markdown)}</td>
                  <td>{number.format(row.originals)}</td><td>{number.format(row.shareX)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="audience-columns">
            <section>
              <h2>Popular sections</h2>
              <table>
                <thead><tr><th scope="col">Section</th><th scope="col">Views</th><th scope="col">Avg. time</th></tr></thead>
                <tbody>{ranking.map(([id, counts]) => (
                  <tr key={id}><th scope="row">{sectionLabels[id]}</th><td>{number.format(counts.views)}</td><td>{duration(counts)}</td></tr>
                ))}</tbody>
              </table>
            </section>
            <section>
              <h2>Reader actions</h2>
              <table>
                <thead><tr><th scope="col">Action</th><th scope="col">Clicks</th></tr></thead>
                <tbody>{actions.map(([label, key]) => (
                  <tr key={key}><th scope="row">{label}</th><td>{number.format(sum(key))}</td></tr>
                ))}</tbody>
              </table>
            </section>
          </div>
        </>
      )}
      <p className="audience-note">Today is in progress. Visitors are estimated separately each UTC day. Average time uses only measured views and pauses in the background, when the window loses focus or after 60 seconds of inactivity. Action counts measure clicks.</p>
    </>
  );
}

export function Audience({ rows, today }: { rows: AudienceRow[] | null; today: string }) {
  return (
    <div className="audience newsprint">
      <div className="admin-heading">
        <h1>Site analytics</h1>
        <p>For referrers, devices, countries and bounce rate, open{" "}
          <a href="https://vercel.com/jackylhh/nervos-lens/analytics" target="_blank" rel="noopener noreferrer">Vercel Analytics ↗</a>.
        </p>
      </div>
      {rows === null ? <p role="status">Analytics are currently unavailable. Reload this page to try again.</p> :
        <Report rows={rows} today={today} />}
    </div>
  );
}
