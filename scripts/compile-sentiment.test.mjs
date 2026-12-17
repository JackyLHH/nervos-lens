import assert from "node:assert/strict";
import test from "node:test";
import { compileSentiment } from "./compile-sentiment.mjs";
import { isCommunitySentiment } from "../lib/community-sentiment.ts";

const end = "2027-01-01";
const xAnalysis = { topics: ["CKB price"], sentiment: "negative", sentimentTarget: "market",
  emotion: "concern", isPromotion: false, confidence: "high" };
const items = Array.from({ length: 5 }, (_, i) => ({ id: "x:" + i, day: end, author: "private" + i,
  source: "x", text: "private source body", xAnalysis }));
const decisions = { end, items: items.map(({ id }) => ({ id, useGrok: true, day: "1999-01-01" })) };
const source = { end, items, gaps: ["x:summary-only", "telegram:pending"] };

test("Grok labels stay private and only verified evidence is counted", () => {
  const result = compileSentiment(source, decisions);
  assert.equal(result.today.mood.negative, 100);
  assert.equal(result.today.market, "Concerned");
  assert.equal(result.today.sample, 5);
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(isCommunitySentiment(result, end), true);
  assert.throws(() => compileSentiment(source, { end, items: [] }));
  assert.throws(() => compileSentiment(source, { end, items: [...decisions.items, decisions.items[0]] }));
  assert.throws(() => compileSentiment(source, { ...decisions, end: "2026-12-30" }));
});

test("headlines inform topics only, no accidental vote or publicly embedded private fields", () => {
  const result = compileSentiment({ ...source, items: items.map(i => ({ ...i, source: "reddit" })) },
    { end, items: items.map(({ id }) => ({ id, ...xAnalysis, confidence: 1 })) });
  assert.equal(result.today.mood, null);
  assert.equal(result.today.topics[0].name, "CKB price");
  assert.equal(isCommunitySentiment({ ...result, items }, end), false);
  for (const patch of [{ body: "private text" }, { note: "@user" }, { sample: -2 },
    { start: "2026-12-25" }, { mood: { positive: 10, neutral: 60, negative: 40 } }]) {
    assert.equal(isCommunitySentiment({ ...result, today: { ...result.today, ...patch } }, end), false);
  }
});
