import test from "node:test";
import assert from "node:assert/strict";
import { analysisHref, compareFigures, readReport } from "../lib/analysis-navigation.ts";
import { filterProjects, projectSpotlight } from "../lib/project-spotlight.ts";

test("report links retain the period and only the relevant overview filter", () => {
  const overview = new URLSearchParams("view=analysis&days=30&forumFilter=authors&watchFilter=open&q=test");
  assert.equal(analysisHref(overview, "forum"), "/?view=analysis&report=forum&days=30&forumFilter=authors");
  assert.equal(analysisHref(overview, "watch"), "/?view=analysis&report=watch&days=30&watchFilter=open");
  assert.equal(analysisHref(overview, "daily"), "/?view=analysis&report=daily&days=30");
  const list = new URLSearchParams("report=forum&q=hello&sort=oldest&days=30&forumFilter=updates");
  assert.equal(analysisHref(list, "projects"), "/?view=analysis&report=projects&days=30");
  assert.equal(analysisHref(list, null), "/?view=analysis&days=30");
  for (const invalid of ["__proto__", "toString", "missing", null]) assert.equal(readReport(invalid), null);
});

test("daily figures sort missing days last without discarding zeroes or negative mood", () => {
  const data = [3, null, 0, -2, null];
  assert.deepEqual(data.slice().sort((a,b) => compareFigures(a,b,true)), [-2,0,3,null,null]);
  assert.deepEqual(data.slice().sort((a,b) => compareFigures(a,b,false)), [3,0,-2,null,null]);
});

test("directory searches names, translations and handles without altering totals or overview order", () => {
  const day = "2026-12-18";
  const items = ["Pocket Node", "PocketNodeCKB", "CellCat"].map((title, i) =>
    ({ title, id: String(i), source: "x", publishedAt: day, url: "https://x.com/ckb/status/" + i }));
  const { rows } = projectSpotlight(items, [{ date: day, paragraphs: ["CellCat testing"] }], day, 7,
    [{ windowStart: day, highlights: [{ detail: "New Quantum Purse build", urls: ["https://x.com/test/status/1"] }] }]);
  assert.equal(filterProjects(rows, "@PocketNodeCKB", "x", "")[0].current.length, 2);
  assert.equal(filterProjects(rows, "暖暖", "telegram", "")[0].current.length, 2);
  assert.equal(filterProjects(rows, "POCKET-NODE", "telegram", "").length, 0);
  assert.equal(filterProjects(rows, "", "briefing", "")[0].name, "Quantum Purse");
  assert.equal(filterProjects(rows, "", "", "platforms")[0].name, "CellCat");
  assert.deepEqual(filterProjects(rows, "", "", "name").map(r=>r.name), ["CellCat", "Pocket Node", "Quantum Purse"]);
  assert.equal(rows.length, 3);
});
