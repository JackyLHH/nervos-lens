import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Exercise the retention boundary without depending on the number of real issues.
const fixture = Array.from({ length: 18 }, (_, i) => {
  const date = offset => new Date(Date.UTC(2027, 0, 3 + offset - i * 7)).toISOString().slice(0, 10);
  const start = date(-6), end = date(0);
  return {
    start, end, number: 18 - i, generatedAt: date(1) + "T02:00:00Z", thumbnail: "/weekly/" + end + ".webp",
    lead: { headline: "This week", alt: "News illustration", detail: "An update", urls: [] },
    marketFigures: [], highlights: [], telegram: [], coverage: "Partial coverage note.",
    weekAhead: { start: date(1), end: date(7), items: [
      { scheduledFor: date(4) + "T23:59:00Z", detail: "Testing ends.", urls: ["https://talk.nervos.org/t/11595"] },
    ] },
    topicDays: { fiber: [{ date: end, stories: [{ detail: "Demo", urls: [] }] }] },
    metrics: { days: Array(7).fill({ messages: 1 }), participants: 1,
      sentiment: { start, end, topics: [{ name: "Fiber" }], sample: 7 } },
  };
});
const { outputFiles } = await build({
  stdin: {
    contents: `export * from "./app/weekly";
      export { weeklyIssues, weeklyFilesFor } from "./lib/weekly";
      export { siteArchiveLimit } from "./lib/briefing-archive";`,
    resolveDir: process.cwd(),
  },
  platform: "node", bundle: true, packages: "external", jsx: "automatic",
  loader: { ".css": "empty" }, format: "cjs", write: false,
  plugins: [{ name: "weekly-fixture", setup(build) {
    build.onLoad({ filter: /weekly\/published\.ts$/ }, () => ({ contents: JSON.stringify(fixture), loader: "json" }));
  } }],
});
const bundle = {};
new Function("module", "require", outputFiles[0].text)(bundle, createRequire(import.meta.url));
const { WeeklyArchive, WeeklyOverview, selectedWeeklyIssue, weeklyIssues, weeklyFilesFor, siteArchiveLimit } = bundle.exports;

test("Weekly archive uses Sunday permalinks and thumbnails, with a separate permanent library", () => {
  const html = renderToStaticMarkup(createElement(WeeklyArchive));
  const issues = weeklyIssues.slice(0, siteArchiveLimit);
  assert.equal(issues.length, 17);
  const links = Array.from(html.matchAll(/href="\/\?edition=weekly&amp;week=([\d-]+)" target="_blank"/g), match => match[1]);
  assert.deepEqual(links, issues.map(issue => issue.end).sort().reverse());
  assert.doesNotMatch(html, /Issue\s+\d+/i);
  assert.match(html, /github\.com\/JackyLHH\/nervos-lens-archive\/tree\/main\/weekly"/);
  assert.equal(selectedWeeklyIssue([]), issues[0]);
  for (const issue of issues) {
    assert.equal(selectedWeeklyIssue([issue.end]), issue);
    assert.equal(new Date(issue.end).getUTCDay(), 0);
    assert.ok(html.includes('src="' + issue.thumbnail + '"'));
    assert.ok(html.includes('<time dateTime="' + issue.end + '">' + issue.dateline.period + '</time>'));
    assert.equal(weeklyFilesFor(issue).permalink, "/?edition=weekly&week=" + issue.end);
  }
  for (const invalid of [[""], ["invalid"], [issues[0].start], [fixture[17].end], [issues[0].end, issues[0].end]]) {
    assert.equal(selectedWeeklyIssue(invalid), undefined);
  }
});

test("Weekly keeps individual deadlines without a range label or a coverage footer", () => {
  const issue = weeklyIssues[1];
  for (const props of [{ issue }, { issue, issues: [] }, { issue, issues: [], archived: true }]) {
    const html = renderToStaticMarkup(createElement(WeeklyOverview, props));
    assert.match(html, /The Week Ahead<\/h2><\/div><ul/);
    assert.match(html, /Dec 31, 23:59 UTC · Testing ends/);
    assert.doesNotMatch(html, /Weekly sentiment draws on|Partial coverage note|ahead-dates|weekly-coverage/);
  }
});

test("Dated reading view keeps the issue downloads and topic sources after daily expiry", () => {
  const issue = weeklyIssues[1];
  const files = weeklyFilesFor(issue);
  const reader = renderToStaticMarkup(createElement(WeeklyOverview, { issue, issues: [], archived: true }));
  const print = renderToStaticMarkup(createElement(WeeklyOverview, { issue }));
  for (const key of ["markdown", "jpg", "pdf"]) {
    assert.ok(reader.includes('data-download="' + key + '" href="' + files[key] + '"'));
  }
  assert.match(reader, /href="\/\?view=digest&amp;edition=weekly"/);
  assert.doesNotMatch(print, /issue-actions|data-download|topic-open|issue-neighbors/);
  assert.match(reader, /topic-open/);
  assert.ok(reader.includes("week=" + weeklyIssues[0].end + '" rel="next"'));
  assert.ok(reader.includes("week=" + weeklyIssues[2].end + '" rel="prev"'));
});
