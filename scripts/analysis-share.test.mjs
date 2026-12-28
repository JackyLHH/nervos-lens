import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["app/analysis-share-model.ts"],
  bundle: true, write: false, format: "esm",
});
const { shareDetails, shareSnapshot } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

const fields = {
  date: "2026-12-26", priceDate: "2026-12-20", telegramDate: "2026-12-24", developerDate: "2026-12-28",
  sources: "x,nervos-talk,reddit", coverageDate: "2026-12-25", forumFilter: "authors", watchFilter: "updated",
};

function draft(target, controls = fields) {
  const snapshot = shareSnapshot(target, "2026-10-29", "2026-12-27", controls);
  const details = shareDetails(snapshot);
  const intent = new URL(details.x);
  assert.equal(intent.origin + intent.pathname, "https://x.com/intent/tweet");
  const link = new URL(intent.searchParams.get("url"));
  assert.equal(link.origin, "https://nervoslens.top");
  assert.equal(link.hash, target === "overview" ? "" : "#analysis-" + target);
  return { ...details, params: Object.fromEntries(link.searchParams), text: intent.searchParams.get("text") };
}

test("overview preserves the displayed dates and filters, omitting implicit defaults", () => {
  assert.deepEqual(draft("overview").params, {
    view: "analysis", date: fields.date, priceDate: fields.priceDate, telegramDate: fields.telegramDate,
    sources: fields.sources, coverageDate: fields.coverageDate, forumFilter: "authors", watchFilter: "updated",
  });
  assert.deepEqual(draft("overview", {
    sources: "none", watchFilter: "all", telegramDate: "2026-12-27", priceDate: "2026-12-27",
  }).params, { view: "analysis", date: "2026-12-27", sources: "none" });
});

test("Telegram Participation uses its own selected UTC day in the chart link, draft and JPG name", () => {
  const telegram = draft("telegram");
  assert.deepEqual(telegram.params, { view: "analysis", telegramDate: "2026-12-24" });
  assert.equal(telegram.filename, "Nervos-Lens-Telegram-Participation-2026-12-24.jpg");
  assert.equal(telegram.text, "Nervos Lens · Telegram Participation · Dec 24, 2026 UTC");
  assert.equal(draft("telegram", {}).params.telegramDate, "2026-12-27");
});

test("each chart opens only its own dates and sources", () => {
  assert.deepEqual(draft("activity").params, { view: "analysis", date: fields.date, sources: fields.sources });
  assert.deepEqual(draft("snapshot").params, { view: "analysis", date: fields.date });
  assert.deepEqual(draft("price").params, { view: "analysis", priceDate: fields.priceDate });
  assert.deepEqual(draft("projects").params, { view: "analysis" });
  assert.deepEqual(draft("developers").params, { view: "analysis" });
  assert.equal(draft("projects").label, "Oct 29, 2026 – Dec 27, 2026");
  assert.equal(draft("developers").label, "30 days to Dec 28, 2026");
});
