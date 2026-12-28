import { plotScale, sumVisible } from "../lib/activity-plot";
import { analysisStart } from "../lib/analysis";
import type { SharePanels } from "./analysis-share-model";
import { ink, type Pen } from "./analysis-share-pen";

const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const stamp = (day: string) => shortDay.format(Date.parse(day));
const count = (n: number | null) => n === null ? "—" : n.toLocaleString("en-US");

function metric(p: Pen, x: number, width: number, label: string, value: string, color?: string) {
  if (color) p.rect(x, 6, 13, 13, color);
  p.text(label, x + (color ? 21 : 0), 13, 19, { color: ink.muted, max: width - (color ? 25 : 4) });
  p.text(value, x, 54, 40, { face: "serif", weight: 650, max: width - 6 });
}

// Keep every calendar slot, even when no value was reported. The selected
// date takes priority over nearby axis labels, including at the two edges.
function frame(p: Pen, dates: string[], selected: string, left = 72) {
  const top = 92, bottom = p.h - 76, height = bottom - top;
  const step = (p.w - left) / dates.length;
  const x = (i: number) => left + (i + .5) * step;
  const bar = Math.min(62, step * .74);
  const active = dates.indexOf(selected);
  const tick = (i: number) => Math.min(p.w - 35, x(i));
  if (active >= 0) {
    const width = Math.min(step, 76);
    p.rect(x(active) - width / 2, top - 6, width, height + 12, "#ebdfcc");
    p.rect(x(active) - width / 2, bottom + 3, width, 3, ink.red);
  }
  const last = dates.length - 1;
  const n = Math.min(5, last);
  for (let i = 0; i <= n; i++) {
    const j = Math.round(last * i / Math.max(1, n));
    if (active >= 0 && Math.abs(tick(j) - tick(active)) < 100) continue;
    p.text(stamp(dates[j]), tick(j), bottom + 23, 18, { align: "center", color: ink.muted });
  }
  if (active >= 0) p.text(stamp(selected), tick(active), bottom + 23, 18, {
    align: "center", weight: 700, color: ink.red,
  });
  function rule(y: number, value: string) {
    p.line(left, y, p.w, y);
    p.text(value, left - 12, y, 17, { face: "mono", color: ink.muted, align: "right", max: left - 12 });
  }
  function missing(i: number, y = top, h = height) {
    const c = p.ctx;
    const start = x(i) - bar / 2;
    c.save();
    c.beginPath();
    c.rect(start, y, bar, h);
    c.clip();
    for (let j = 0; j < bar + h; j += 9) p.line(start + j, y, start + j - h, y + h, ink.rule);
    c.restore();
  }
  return { x, bar, top, bottom, height, rule, missing, active };
}

function notes(p: Pen, ...labels: (string | false)[]) {
  p.text(labels.filter(Boolean).join("  ·  "), 0, p.h - 12, 17, { color: ink.muted, max: p.w });
}

export function paintActivity(p: Pen, { dates, selected, series, partial, estimated }: SharePanels["activity"]) {
  if (!series.length || !dates.length) {
    p.text(series.length ? "No activity recorded" : "All sources hidden", p.w / 2, p.h / 2, 28, { align: "center" });
    return;
  }
  const chart = frame(p, dates, selected);
  const totals = dates.map((_, i) => sumVisible(series.map(s => s.values[i])));
  const { step, max } = plotScale(Math.max(1, ...totals.map(n => n ?? 0)));
  const width = p.w / (1 + series.length);
  const dayTotal = totals[chart.active] ?? null;
  metric(p, 0, width, "Recorded items", count(dayTotal));
  series.forEach((s, i) => {
    const x = width * (i + 1);
    p.line(x - 18, 6, x - 18, 66);
    const value = count(s.values[chart.active] ?? null);
    metric(p, x, width - 22, s.name, value + (s.partial && s.values[chart.active] != null ? "*" : ""), s.color);
  });
  for (let i = 0; i <= 4; i++) chart.rule(chart.bottom - chart.height * i / 4, count(step * i));
  totals.forEach((total, i) => {
    if (total === null) return chart.missing(i);
    let cursor = chart.bottom;
    for (const s of series) {
      const h = chart.height * (s.values[i] ?? 0) / max;
      cursor -= h;
      if (h) p.rect(chart.x(i) - chart.bar / 2, cursor, chart.bar, h, s.color);
    }
  });
  const switchDay = series.find(s => s.name === "Telegram") && dates.indexOf(analysisStart) > 0;
  notes(p, series.some(s => s.partial && s.values[chart.active] != null) ? "* Partial coverage" : partial && "Partial coverage",
    series.some(s => s.values[chart.active] == null) && "— Unavailable",
    estimated && "Reddit date estimated", totals.includes(null) && "Stripes mark missing days",
    !!switchDay && "Telegram switched to three groups on " + stamp(analysisStart));
}

export function paintPrice(p: Pen, { rows, selected }: SharePanels["price"]) {
  if (!rows.length) return;
  const chart = frame(p, rows.map(row => row.date), selected, 100);
  const active = rows[chart.active];
  const price = (n: number) => "$" + n.toFixed(5);
  const balance = active?.balance;
  metric(p, 0, 320, "CKB close (USD)", active?.close == null ? "—" : price(active.close), ink.blue);
  metric(p, 345, 300, "Net sentiment", balance == null ? "—" : (balance > 0 ? "+" : "") + balance + " pp");
  p.text("Positive minus negative", p.w, 16, 19, { align: "right", color: ink.muted });
  p.text("in percentage points", p.w, 46, 19, { align: "right", color: ink.muted });

  // Independent vertical scales, sharing only the calendar. Draw each
  // adjacent pair so a gap neither joins the line nor hides a single point.
  const prices = rows.flatMap(row => row.close === null ? [] : [row.close]);
  const high = Math.max(...prices), low = Math.min(...prices);
  const half = (chart.height - 30) / 2;
  const y = (v: number) => chart.top + half * (high === low ? .5 : (high - v) / (high - low));
  if (prices.length) {
    chart.rule(y(high), price(high));
    if (high !== low) chart.rule(y(low), price(low));
  } else p.text("No closing prices available", 0, chart.top + half / 2, 20, { color: ink.muted });
  const limit = 10 * Math.ceil(Math.max(10, ...rows.map(row => Math.abs(row.balance ?? 0))) / 10);
  const mid = chart.bottom - half / 2;
  chart.rule(mid - half / 2, "+" + limit + " pp");
  chart.rule(mid, "0");
  chart.rule(chart.bottom, "−" + limit + " pp");
  rows.forEach(({ close, balance }, i) => {
    const x = chart.x(i);
    const previous = rows[i - 1]?.close;
    if (close !== null) {
      if (previous != null) p.line(chart.x(i - 1), y(previous), x, y(close), ink.blue, 3);
      p.ctx.beginPath();
      p.ctx.arc(x, y(close), i === chart.active ? 5 : 2.6, 0, Math.PI * 2);
      p.ctx.fillStyle = ink.blue;
      p.ctx.fill();
    }
    if (balance === null) return chart.missing(i, mid - half / 2, half);
    const dy = half / 2 * balance / limit;
    p.rect(x - chart.bar / 2, mid - Math.max(dy, 0), chart.bar, Math.max(1, Math.abs(dy)),
      balance === 0 ? ink.black : balance > 0 ? ink.green : ink.red);
  });
  notes(p, "Price data from CoinGecko", rows.some(r => r.balance !== null && r.partial) && "Partial sentiment coverage",
    rows.some(r => r.balance === null) && "Stripes mark missing mood estimates");
}

export function paintTrend(p: Pen, { days, selected }: SharePanels["trend"]) {
  if (!days.length) return;
  const chart = frame(p, days.map(day => day.date), selected);
  const current = days[chart.active]?.mood;
  const recorded = days.filter(day => day.mood).length;
  const tones = ["positive", "neutral", "negative"] as const;
  const colors = [ink.green, ink.neutral, ink.red];
  for (const [i, tone] of tones.entries()) {
    metric(p, i * 225, 220, tone[0].toUpperCase() + tone.slice(1), current ? current[tone] + "%" : "—", colors[i]);
  }
  metric(p, 730, 270, "Days with data", recorded + " of " + days.length);
  for (let i = 0; i <= 4; i++) chart.rule(chart.bottom - chart.height * i / 4, 25 * i + "%");
  days.forEach(({ mood }, i) => {
    if (!mood) return chart.missing(i);
    let cursor = chart.top;
    tones.forEach((tone, t) => {
      const height = mood[tone] * chart.height / 100;
      p.rect(chart.x(i) - chart.bar / 2, cursor, chart.bar, height, colors[t]);
      cursor += height;
    });
  });
  notes(p, !current && "No comparable mood estimate for the selected day",
    days.some(day => day.mood && day.partial) && "Partial coverage", recorded < days.length && "Stripes mark missing days");
}
