import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";
import { editionKey } from "./edition-assets.mjs";

// Exercise the production renderer and reader with two consecutive issues.
const { outputFiles } = await build({
  stdin: {
    contents: `export { editions } from "./scripts/edition-markup";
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
