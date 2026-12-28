import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { SharePanels } from "./analysis-share-model";
import { ink, type Pen } from "./analysis-share-pen";

const count = (n: number) => n.toLocaleString("en-US");
const caption = { color: ink.muted, weight: 600 };
const title = { face: "serif", weight: 640 } as const;

function strip(p: Pen, labels: string[], totals: string[]) {
  const width = p.w / labels.length;
  labels.forEach((label, i) => {
    const x = (i + .5) * width;
    if (i) p.line(i * width, 4, i * width, 52);
    p.text(totals[i], x, 18, p.w > 500 ? 37 : 31, { ...title, align: "center", max: width - 12 });
    p.text(label, x, 45, p.w > 500 ? 16 : 14, { ...caption, align: "center" });
  });
  p.line(0, 62, p.w, 62);
}

function bar(p: Pen, x: number, y: number, width: number, height: number, fraction: number, color: string) {
  p.rect(x, y, width, height, "#e4dfd3");
  if (fraction > 0) p.rect(x, y, Math.max(1, width * fraction), height, color);
}

function empty(p: Pen, label: string) {
  p.text(label, p.w / 2, p.h / 2, 18, { color: ink.muted, align: "center", max: p.w });
}

export function paintProjects(p: Pen, data: SharePanels["projects"]) {
  const rows = data.rows.slice(0, 5);
  if (!rows.length) return empty(p, "No project mentions available");
  const wide = p.w > 500;
  const peak = Math.max(1, ...rows.map(row => row.total));
  const dailyPeak = Math.max(1, ...rows.flatMap(row => row.daily));
  const barX = wide ? 733 : 252;
  const barEnd = p.w - (wide ? 75 : 58);
  p.text("PROJECT", 0, 13, wide ? 16 : 14, caption);
  if (wide) p.text("DAILY MENTIONS", 502, 13, 16, { ...caption, align: "center" });
  p.text("MENTIONS", p.w, 13, wide ? 16 : 14, { ...caption, align: "right" });
  const step = (p.h - 31 - (data.partial ? 30 : 0)) / 5;
  rows.forEach(({ name, total, daily, sources }, i) => {
    const y = 31 + step * (i + .5);
    const max = wide ? 301 : barX - 12;
    p.line(0, y - step / 2, p.w, y - step / 2);
    p.text(name, 0, y - 8, wide ? 25 : 21, { ...title, max });
    p.text(sources, 0, y + 12, wide ? 15 : 14, { color: ink.muted, max });
    if (wide && daily.length) {
      const unit = 350 / daily.length;
      p.line(327, y + 16, 677, y + 16);
      daily.forEach((n, day) => {
        if (!n) return;
        const height = Math.max(1, 35 * n / dailyPeak);
        p.rect(327 + day * unit, y + 16 - height, unit * .8, height, ink.green);
      });
    }
    bar(p, barX, y - 4, barEnd - barX, 8, total / peak, ink.green);
    p.text(total ? count(total) : "—", p.w, y, wide ? 29 : 25, { ...title, align: "right", max: p.w - barEnd - 8 });
  });
  if (data.partial) p.text("Partial coverage", 0, p.h - 10, 14, { ...caption, color: ink.red });
}

export function paintDevelopers(p: Pen, { month, asOf }: SharePanels["developers"]) {
  if (!month) return empty(p, "CKB Pulse rankings unavailable");
  const wide = p.w > 500;
  strip(p, ["GitHub updates", "Projects", "People"], [month.updates, month.projects, month.people].map(count));
  // The two boards use the same peak so their bar lengths can be compared.
  const peak = Math.max(1, ...month.repos.concat(month.contributors).map(row => row.updates));
  const width = p.w / 2 - (wide ? 24 : 12);
  p.line(p.w / 2, 72, p.w / 2, 301);
  [month.repos, month.contributors].forEach((rows, column) => {
    const x = column ? p.w - width : 0;
    const end = x + width;
    p.text(column ? "ACTIVE PEOPLE" : "ACTIVE PROJECTS", x, 82, wide ? 16 : 13, caption);
    p.text("Updates", end, 82, wide ? 16 : 13, { ...caption, align: "right" });
    if (!rows.length) p.text("No activity", x, 120, 16, caption);
    rows.slice(0, 5).forEach(({ name, updates }, i) => {
      const y = 117 + i * 41;
      const [owner, repo] = name.split("/");
      const numberWidth = wide ? 62 : 48;
      const labelX = x + (wide ? 32 : 24);
      const max = wide ? 218 : end - numberWidth - labelX;
      p.text(String(i + 1).padStart(2, "0"), x, y, wide ? 16 : 13, { face: "mono", color: ink.red, weight: 650 });
      p.text(repo || "@" + name, labelX, repo ? y - 7 : y, wide ? 22 : 17, { ...title, max });
      if (repo) p.text("@" + owner, labelX, y + 9, wide ? 14 : 12, { color: ink.muted, max });
      const start = wide ? labelX + max + 12 : labelX;
      bar(p, start, wide ? y - 3 : y + 17, end - start - (wide ? numberWidth : 0),
        wide ? 6 : 2, updates / peak, column ? ink.blue : ink.green);
      p.text(count(updates), end, y, wide ? 19 : 15, { weight: 650, align: "right", max: numberWidth - 4 });
    });
  });
  p.text("Source · CKB Pulse", 0, 324, 14, caption);
  if (asOf) p.text(formatBriefingDate(asOf) + " · " + asOf.slice(11, 16) + " UTC", p.w, 324, 14,
    { color: ink.muted, align: "right" });
}

// Keep a second line for longer headlines, truncating only the last line.
function headline(p: Pen, text: string, y: number, size: number) {
  p.ctx.save();
  p.ctx.font = title.weight + " " + size + "px Newsreader, Georgia, serif";
  const words = text.split(/\s+/);
  let split = 1;
  while (split < words.length && p.ctx.measureText(words.slice(0, split + 1).join(" ")).width <= p.w) split++;
  p.ctx.restore();
  p.text(words.slice(0, split).join(" "), 0, y, size, { ...title, max: p.w });
  if (split < words.length) p.text(words.slice(split).join(" "), 0, y + size + 2, size, { ...title, max: p.w });
}

export function paintForum(p: Pen, data: SharePanels["forum"]) {
  strip(p, ["Topics", "Replies", "Author replies"], data.totals);
  if (!data.items.length) return empty(p, data.partial ? "Replies unavailable" : "No matching replies");
  data.items.slice(0, 3).forEach(({ title, date, author }, i) => {
    const y = 80 + i * 78;
    if (i) p.line(0, y - 14, p.w, y - 14);
    p.text(formatBriefingDate(date), 0, y, 14, { ...caption, color: ink.red });
    if (author) p.text("@" + author.replace(/^@/, ""), p.w, y, 14, { ...caption, align: "right", max: p.w - 130 });
    headline(p, title, y + 25, 20);
  });
  p.text(data.filter, 0, 324, 14, caption);
  if (data.partial) p.text("Partial coverage", p.w, 324, 14, { ...caption, align: "right", color: ink.red });
}

export function paintWatch(p: Pen, data: SharePanels["watch"]) {
  if (!data.items.length) return empty(p, "No matching items");
  data.items.slice(0, 3).forEach(({ title, date, status }, i) => {
    const y = 17 + i * 101;
    if (i) p.line(0, y - 17, p.w, y - 17);
    p.text(status, 0, y, 16, { ...caption, color: ink.red });
    p.text(formatBriefingDate(date), p.w, y, 15, { ...caption, align: "right" });
    headline(p, title, y + 31, 23);
  });
  p.text(data.filter === "All" ? "All statuses" : data.filter, 0, 324, 14, caption);
}
