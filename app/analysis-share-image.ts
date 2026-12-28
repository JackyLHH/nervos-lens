import { analysisStart } from "../lib/analysis";
import { formatBriefingDate as date } from "../lib/daily-briefing-date";
import { paintDevelopers, paintForum, paintProjects, paintWatch } from "./analysis-share-lists";
import { shareTitles, type SharePanels, type ShareSnapshot } from "./analysis-share-model";
import { ink, pen, type Pen } from "./analysis-share-pen";
import { paintActivity, paintPrice, paintTrend } from "./analysis-share-series";

const heading = { face: "serif", weight: 670 } as const;
const muted = { color: ink.muted, weight: 520 };
const right = { align: "right" } as const;
const colors = [ink.green, ink.neutral, ink.red];
const short = (s: string) => date(s).split(",")[0];
const period = (from: string, to: string) => from === to ? date(to)
  : (from.slice(0, 4) === to.slice(0, 4) ? short(from) : date(from)) + " – " + date(to);

function paintSnapshot(p: Pen, day: SharePanels["snapshot"]) {
  p.line(461, 0, 461, p.h - 4);
  p.text("COMMUNITY MOOD", 0, 15, 18, { ...muted, weight: 650 });
  p.text("HOT TOPICS", 490, 15, 18, { ...muted, weight: 650 });
  if (day.mood) {
    const tones = ["positive", "neutral", "negative"] as const;
    let x = 0;
    tones.forEach((key, i) => {
      const value = day.mood![key];
      const width = 426 * value / 100;
      p.rect(x, 55, width, 32, colors[i]);
      x += width;
      const col = i * 149;
      p.text(key[0].toUpperCase() + key.slice(1), col, 129, 21, muted);
      p.text(value + "%", col, 181, 48, { ...heading, max: 139 });
    });
  } else p.text("No mood estimate", 0, 133, 32, heading);
  p.line(0, 228, 426, 228);
  p.text(day.sample ? day.sample.toLocaleString("en-US") + " sampled  ·  " + day.sources.length + " sources" :
    "No sample for this day", 0, 259, 19, muted);
  if (day.date < analysisStart || day.partial) {
    p.text(day.date < analysisStart ? "Earlier Telegram coverage" : "Partial coverage", 0, 301, 18,
      { color: ink.red, weight: 600 });
  }
  if (!day.topics.length) p.text("No ranked topics", 490, 133, 32, heading);
  day.topics.slice(0,5).forEach(({ name, rank, previousRank }, i) => {
    const y = 72 + i * 57;
    p.line(490, y - 30, p.w, y - 30);
    p.text(String(rank).padStart(2, "0"), 490, y, 21, { face: "mono", color: ink.red, weight: 650 });
    p.text(name, 536, y, 27, { ...heading, max: 392 });
    if (day.previousAvailable) {
      const diff = previousRank === null ? null : previousRank - rank;
      p.text(diff === null ? "New" : !diff ? "–" : (diff > 0 ? "↑ " : "↓ ") + Math.abs(diff), p.w, y, 20,
        { ...right, color: diff && diff > 0 ? ink.green : ink.muted, weight: 650 });
    }
  });
}

function paintCoverage(p: Pen, data: SharePanels["coverage"]) {
  const total = data.categories.reduce((n, c) => n + c.count, 0);
  if (!data.editions) return p.text("No categorized briefing", 0, 46, 25, heading);
  p.text(total + (total === 1 ? " story" : " stories"), 0, 19, 27, heading);
  p.text(period(data.start, data.end), p.w, 19, 17, { ...right, ...muted });
  const peak = Math.max(1, ...data.timeline.map(row => row?.reduce((a, b) => a + b, 0) ?? 0));
  const step = p.w / data.timeline.length;
  data.timeline.forEach((row, i) => {
    let y = 109;
    if (!row) return p.text("–", (i + .5) * step, y - 6, 13, muted);
    row.forEach((n, j) => {
      const height = 64 * n / peak;
      y -= height;
      if (data.timeline.length === 1) {
        const preceding = row.slice(0, j).reduce((a, b) => a + b, 0);
        p.rect(p.w * preceding / peak, 56, p.w * n / peak, 35, data.categories[j].color);
      } else p.rect((i + .1) * step, y, .8 * step, height, data.categories[j].color);
    });
  });
  p.line(0, 109, p.w, 109);
  data.categories.forEach(({ name, count, color }, i) => {
    const ratio = total ? count / total : 0;
    const y = 136 + i * 36;
    if (i) p.line(0, y - 18, p.w, y - 18);
    p.rect(0, y - 6, 12, 12, color);
    p.text(name, 24, y, 20, { ...heading, max: p.w - 137 });
    p.text(String(count), p.w - 70, y, 18, { ...right, weight: 630 });
    p.text(total ? Math.round(ratio * 100) + "%" : "—", p.w, y, 17, { ...right, ...muted });
  });
}

function paintTelegram(p: Pen, { rows, selected, partial }: SharePanels["telegram"]) {
  const day = rows.find(row => row.date === selected);
  if (!day) return p.text("No Telegram summaries", 0, 46, 25, heading);
  const stats = [day.messages, day.people, day.people && day.messages !== null ? (day.messages / day.people).toFixed(2) : null];
  ["Messages", "Distinct users", "Per user"].forEach((name, i) => {
    const x = i * 165;
    p.text(name, x, 12, 16, muted);
    p.text(String(stats[i] ?? "—"), x, 53, 34, heading);
  });
  const step = p.w / rows.length;
  const top = Math.max(1, ...rows.flatMap(row => [row.messages ?? 0, row.people ?? 0]));
  const y = (n: number) => 240 - 143 * n / top;
  p.line(0, 240, p.w, 240);
  rows.forEach(({ messages, people, date }, i) => {
    const x = (i + .5) * step;
    if (date === selected) p.rect(x - step / 2, 91, step, 149, "#e8deca");
    if (messages !== null) p.rect(x - step * .32, y(messages), .64 * step, 240 - y(messages), ink.green);
    else p.text("–", x, 228, 14, muted);
    const prior = rows[i - 1]?.people;
    if (people !== null) {
      if (prior != null && date !== analysisStart) p.line(x - step, y(prior), x, y(people), ink.red, 2.7);
      p.rect(x - 3, y(people) - 3, 6, 6, ink.red);
    }
  });
  p.text(short(rows[0].date), 0, 261, 15, muted);
  p.text(short(rows.at(-1)!.date), p.w, 261, 15, { ...muted, ...right });
  p.rect(0, 288, 12, 12, ink.green);
  p.text("Messages", 21, 295, 16, muted);
  p.line(132, 294, 152, 294, ink.red, 3);
  p.text("Distinct users", 161, 295, 16, muted);
  if (partial) p.text("Partial coverage", p.w, 295, 15, { color: ink.red, ...right });
  if (rows[0].date < analysisStart && rows.at(-1)!.date >= analysisStart) {
    p.text("Three groups since " + date(analysisStart), 0, 325, 15, muted);
  }
}

const paint: { [K in keyof SharePanels]: (p: Pen, data: SharePanels[K]) => void } = {
  activity: paintActivity, snapshot: paintSnapshot, trend: paintTrend, projects: paintProjects,
  developers: paintDevelopers, coverage: paintCoverage, telegram: paintTelegram, price: paintPrice,
  forum: paintForum, watch: paintWatch,
};
const titles = {
  ...shareTitles, trend: "Community Mood Trend", telegram: "Telegram Participation", coverage: "Ecosystem Breakdown",
  forum: "Forum Follow-ups", watch: "What to Watch",
};

function draw(ctx: CanvasRenderingContext2D, snapshot: ShareSnapshot, rows: (keyof SharePanels)[][], height: number) {
  const { panels, start, end, target } = snapshot;
  const full = target === "overview";
  const p = pen(ctx, 1000, height);
  p.rect(0, 0, 1080, height, ink.paper);
  ctx.translate(40, 0);
  // Use the same shutter silhouette as the site masthead.
  ctx.save();
  ctx.translate(17, 42);
  const blade = new Path2D("M-15.8 -6.26 A17 17 0 0 1 -3.9 -16.55 L2.04 -6.26 Z");
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i === 1 ? ink.red : ink.black;
    ctx.fill(blade);
    ctx.rotate(Math.PI / 3);
  }
  ctx.restore();
  p.text("Nervos Lens", 45, 43, 29, { weight: 730 });
  const window = period(start, end) + " UTC";
  let caption = window;
  if (target === "developers") caption = "CKB Pulse  ·  Rolling 30 days";
  if (target === "snapshot") caption = date(snapshot.selected) + " UTC";
  p.text(caption, 1000, 43, 21, { ...muted, ...right });
  p.line(0, 75, 1000, 75, ink.black, 2);
  p.line(0, 80, 1000, 80, ink.black);
  if (full) {
    p.text("Ecosystem Analysis", 0, 136, 57, heading);
    p.text("NERVOS  /  CKB", 1000, 133, 20, { ...right, face: "mono", color: ink.red, weight: 700 });
  }
  const labels: Partial<Record<keyof SharePanels, string>> = {
    activity: panels.activity?.selected, price: panels.price?.selected, telegram: panels.telegram?.selected,
    trend: panels.trend?.selected, snapshot: panels.snapshot?.date,
  };
  function block<K extends keyof SharePanels>(key: K, x: number, y: number, w: number) {
    const data = panels[key];
    const painter = paint[key];
    const label = labels[key];
    const rightText = key === "developers" ? "Rolling 30 days" : key === "projects" ? panels.projects?.days + " days" :
      label ? date(label) + " UTC" : "";
    if (full) p.line(x, y, x + w, y, ink.black, 2);
    p.text(titles[key], x, y + (full ? 36 : 43), full ? w < 500 ? 30 : 37 : 49, { ...heading, max: w - (rightText ? full ? 157 : 235 : 0) });
    if (rightText && (full || key === "activity" || key === "price")) {
      p.text(rightText, x + w, y + (full ? 34 : 41), full ? 16 : 22, { ...right, weight: 650, color: ink.red });
    }
    p.line(x, y + (full ? 62 : 80), x + w, y + (full ? 62 : 80));
    ctx.save();
    ctx.translate(x, y + (full ? 80 : 102));
    const inner = pen(ctx, w, 336);
    if (data) painter(inner, data);
    else inner.text("Data unavailable", 0, 60, 24, muted);
    ctx.restore();
  }
  rows.forEach((keys, i) => {
    const y = full ? 181 + 437 * i : 92;
    if (keys.length > 1) p.line(500, y, 500, y + 414);
    keys.forEach((key, j) => block(key, j * 526, y, keys.length === 1 ? 1000 : 474));
  });
  p.line(0, height - 58, 1000, height - 58, ink.black, 2);
  p.text("NERVOS LENS   /   ANALYSIS", 0, height - 27, 16, { ...muted, weight: 630, face: "mono" });
  p.text("nervoslens.top", 1000, height - 27, 21, { ...right, weight: 650 });
}

export async function shareImage(snapshot: ShareSnapshot) {
  const { panels, target } = snapshot;
  const rows: (keyof SharePanels)[][] = target !== "overview" ? [[target]] : [
    ["activity"], ["snapshot"], ["coverage", "telegram"], ["projects", "developers"], ["forum", "watch"], ["price"],
  ];
  if (target === "overview" && panels.trend && panels.trend.days.length >= 30) rows.splice(2, 0, ["trend"]);
  const height = target === "overview" ? 241 + 437 * rows.length : 610;
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 2160;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Canvas unavailable");
  try {
    ctx.scale(2, 2);
    draw(ctx, snapshot, rows, height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      image => image && image.type === "image/jpeg" ? resolve(image) : reject(new Error("JPG unavailable")),
      "image/jpeg", .95,
    ));
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    canvas.width = canvas.height = 0;
  }
}
