import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { editionKey } from "./edition-assets.mjs";
import { aggregateSentiment } from "./community-sentiment.mjs";

// Exercise the production renderer and reader with two consecutive issues.
const { outputFiles } = await build({
  stdin: {
    contents: `export { editions } from "./scripts/edition-markup";
      export { DailyDigest } from "./app/daily-digest";
      export { ReadingTools } from "./app/press-tools";
      export { editionFiles } from "./lib/edition";
      export { dailyBriefingMarkdown } from "./lib/discussion-summary-markdown";`,
    resolveDir: process.cwd(),
  },
  platform: "node", bundle: true, packages: "external", jsx: "automatic",
  loader: { ".css": "empty" }, format: "cjs", write: false,
});
const exports = {};
new Function("module", "require", outputFiles[0].text)(exports, createRequire(import.meta.url));
const { editions, editionFiles, dailyBriefingMarkdown } = exports.exports;
const end = Math.floor(Date.now() / 86400000) * 86400000;
function issue(daysAgo, name) {
  const date = offset => new Date(end - (daysAgo + offset) * 86400000).toISOString();
  return {
    windowStart: date(1), windowEnd: date(0), generatedAt: date(0),
    sources: ["x", "nervos-talk"], highlights: [], featuredDiscussions: [],
    developerActivity: {
      asOf: date(0),
      day: { projects: [{ repo: name + "/app", organisation: null }], people: [name] },
      news: [{ repo: name + "/news", organisation: null, description: "An update." }],
    },
  };
}

test("Daily shows one day's sentiment and retains the week for Weekly", () => {
  const row = issue(0, "daily");
  const day = row.windowStart.slice(0, 10);
  const prior = issue(1, "prior").windowStart.slice(0, 10);
  const sentiment = aggregateSentiment({ end: day, items: [day, prior].map(date => ({
    day: date, source: "nervos-talk", id: date, topics: [date === day ? "Fiber" : "Weekly only"],
    sentiment: null, sentimentTarget: "ecosystem",
  })) });
  const daily = { ...row, sentiment };
  const [entry] = editions(end, { issues: [daily] }).entries;
  assert.ok(entry.json.sentiment.week.topics.some(topic => topic.name === "Weekly only"));
  for (const output of [entry.markup(), dailyBriefingMarkdown(daily)]) {
    assert.equal(output.match(/Community Mood/g)?.length, 1);
    assert.match(output, /Fiber/);
    assert.doesNotMatch(output, /Weekly only|Past 7 days|mood-window/);
  }
});

test("Archive renders the reader and both menus use the selected issue's downloads", () => {
  const older = issue(1, "earlier");
  const issues = [issue(0, "latest"), older];
  const files = editionFiles(older, false);
  const html = renderToStaticMarkup(createElement("main", null,
    createElement(exports.exports.ReadingTools, { files }),
    createElement(exports.exports.DailyDigest, { day: older.windowEnd.slice(0, 10), issues })));
  assert.match(html, /today-content/);
  assert.match(html, /repo=earlier%2Fapp/);
  assert.doesNotMatch(html, /issue-views|issue-sheet|>Reading view<|>Newspaper<|>Open PDF/);
  assert.equal(new Set(Array.from(html.matchAll(/<h2 id="([^"]+)">Download this edition/g), m => m[1])).size, 2);
  for (const key of ["markdown", "jpg", "pdf"]) {
    assert.equal(html.split(`data-download="${key}" href="${files[key]}"`).length - 1, 2);
  }
});

test("a single dated sheet moves from Share into Archive without changing its board", () => {
  const first = issue(1, "earlydev");
  const next = issue(0, "laterdev");
  const initial = editions(end, { issues: [first] });
  const current = editions(end, { issues: [next, first] });
  assert.equal(initial.entries.length, 1);
  assert.equal(current.entries.length, 2);
  assert.equal(current.latest, current.entries[0].json);
  const previous = current.entries[1];
  assert.deepEqual(initial.entries[0].json, previous.json);
  assert.equal(initial.entries[0].markup(), previous.markup());
  assert.equal(previous.print, null);
  assert.ok(current.entries[0].print);
  for (const key of ["pdf", "jpg", "markdown"]) {
    assert.equal(editionFiles(first, true)[key], previous.files[key]);
    assert.ok(previous.json.downloads[key].endsWith(previous.files[key]));
  }
  for (const output of [previous.markup(), dailyBriefingMarkdown(first)]) {
    assert.match(output, /Developer Activity/);
    assert.match(output, /earlydev/);
    assert.match(output, /An update/);
    assert.doesNotMatch(output, /laterdev/);
  }
  const revised = editions(end, { issues: [{ ...first, developerActivity: null }] }).entries[0];
  assert.notEqual(editionKey(previous, "template"), editionKey(revised, "template"));
  assert.match(revised.markup(), /unavailable for this edition/);
  const legacy = { ...first };
  delete legacy.developerActivity;
  const older = editions(end, { issues: [next, legacy] }).entries[1];
  assert.doesNotMatch(older.markup(), /Developer Activity|laterdev/);
});
