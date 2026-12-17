import assert from "node:assert/strict";
import test from "node:test";
import { aggregateSentiment } from "./community-sentiment.mjs";

const end = "2027-01-02";
const ago = offset => new Date(Date.parse(end) - offset * 86_400_000).toISOString().slice(0, 10);
const batch = (n, props = {}) => Array.from({ length: n }, (_, index) => ({
  day: end, source: "x", id: String(index), author: `private-user-${index}`,
  topics: ["Fiber"], sentiment: "positive", sentimentTarget: "ecosystem", ...props,
}));
const summarize = (items, extra) => aggregateSentiment({ items, end, ...extra });

test("select exact UTC dates across years, omit future evidence and avoid imaginary observations", () => {
  const result = summarize([-1, 1, 6, 7, 13].map(n => batch(1, { id: String(n), day: ago(n) })[0]));
  assert.equal(result.partial, true);
  assert.deepEqual(result.today, {
    start: end, end, days: 0, sources: [], sample: 0, topics: [], mood: null,
    market: "Limited data", ecosystem: "Limited data", note: "",
  });
  assert.equal(result.week.start, "2026-12-27");
  assert.equal(result.week.sample, 2);
  assert.equal(result.week.days, 2);
  assert.deepEqual(result.week.sources, ["x"]);
  assert.equal(result.week.mood, null);
});

test("deduplicate IDs and cross-posts, collapse repeat votes and keep aggregate output private", () => {
  const rows = batch(5, { duplicateGroup: "copy", text: "private body", author: "@private-user" });
  rows.push(...batch(10, { source: "telegram", author: "private-user", sentiment: "negative" }));
  const result = summarize([...rows, ...rows]);
  assert.equal(result.today.sample, 11);
  assert.equal(result.today.mood, null);
  assert.equal(result.today.ecosystem, "Limited data");
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.deepEqual(result, summarize(rows.toReversed()));
  assert.throws(() => summarize(batch(3, { topics: ["@handle"] })));
  assert.throws(() => summarize(rows, { notes: { week: "https://example.com" } }));
  assert.throws(() => summarize(rows, { notes: { today: "<div>Secret</div>" } }));
});

test("uncertain and promotional content can surface topics but cannot force a mood estimate", () => {
  for (const props of [{ confidence: 0.52 }, { sentiment: null }, { isPromotion: true }, { author: null }]) {
    const { today } = summarize(batch(30, props));
    assert.equal(today.mood, null);
    assert.equal(today.market, "Limited data");
    assert.equal(today.ecosystem, "Limited data");
    assert.deepEqual(today.topics, [{ name: "Fiber", trend: null }]);
  }
  const organic = batch(5, { sentiment: "negative" });
  const sameUser = batch(40, { source: "telegram", author: "@spam", isPromotion: true });
  assert.ok(summarize([...organic, ...sameUser]).today.mood.negative >= 90);
});

test("balance platforms, merge topic spellings, separate market tone and ecosystem tone", () => {
  const x = batch(20, { emotion: "excitement", topics: ["Fiber", "fiber"] });
  const telegram = batch(146, {
    source: "telegram", sentimentTarget: "market", emotion: "frustration",
    sentiment: "negative", topics: ["Market prices"],
  });
  const { today } = summarize([...x, ...telegram]);
  assert.equal(today.market, "Frustrated");
  assert.equal(today.ecosystem, "Excited");
  assert.ok(today.mood.negative > 50 && today.mood.negative < 65);
  assert.equal(today.mood.neutral, 0);
  assert.equal(today.topics.length, 2);
});

test("round to 100 and calculate weekly mood directly from evidence, including sparse days", () => {
  const items = batch(9).map((item, i) => ({
    ...item, day: ago(i % 5), sentiment: ["positive", "neutral", "negative"][i % 3],
  }));
  const { today, week } = summarize(items);
  assert.equal(today.mood, null);
  assert.deepEqual(Object.values(week.mood).sort(), [33, 33, 34]);
  assert.equal(week.ecosystem, "Mixed");
  assert.equal(week.days, 5);
});

test("compare shares only with a well covered prior week, cap the list at five", () => {
  const rows = Array.from({ length: 14 }, (_, n) => batch(20).map((row, i) => ({
    ...row, day: ago(n), id: n + "-" + i,
    source: ["telegram", "nervos-talk", "x", "reddit"][i % 4],
    topics: [i < (n < 7 ? 15 : 5) ? "Fiber" : "CKB DAO", "Governance", "Topic " + i],
  }))).flat();
  const analysis = summarize(rows);
  assert.equal(analysis.partial, false);
  assert.equal(analysis.week.days, 7);
  assert.equal(analysis.week.topics.length, 5);
  const trend = (window, name) => window.topics.find(row => row.name === name)?.trend;
  assert.equal(trend(analysis.week, "Fiber"), "up");
  assert.equal(trend(analysis.week, "CKB DAO"), "down");
  assert.equal(trend(analysis.week, "Governance"), "steady");
  assert.equal(summarize(rows, { partial: true }).today.topics.every(row => row.trend === null), true);
  assert.equal(summarize(rows.slice(0, -20)).week.topics.every(row => row.trend === null), true);
});

test("fail closed on malformed dates, stances, source names and invalid weights", () => {
  for (const props of [{ source: "other" }, { confidence: 90 }, { day: "2026-02-29" },
    { sentiment: "unknown" }, { engagement: -1 }, { isPromotion: "false" }]) {
    assert.throws(() => summarize(batch(1, props)), /Invalid sentiment input/);
  }
  assert.throws(() => summarize([], { end: "2026-12-16T12:00:00Z" }), /Invalid reporting window/);
});
