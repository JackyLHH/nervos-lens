import assert from "node:assert/strict";
import test from "node:test";
import { analysisMarketDays, marketDays, marketLookback, matchFigures, weeklyMarkets } from "./edition-markets.mjs";
import { dailyChange } from "../lib/market-change.ts";

const day = "2026-12-31";
const start = Date.parse("2026-12-31T00:00:00Z");
const end = Date.parse("2027-01-01T00:00:00Z");
const explorerStart = Date.parse("2026-12-30T16:00:00Z") / 1000;
const hashRow = (time, rate) => ({
  attributes: { created_at_unixtimestamp: String(time), avg_hash_rate: String(rate) },
});

const issue = day => ({ windowStart: day + "T00:00:00.000Z" });

test("cover the full 60-day chart even with short and sparse archives", () => {
  const days = analysisMarketDays({ issues: [issue("2026-12-18"), issue("2026-11-02")] });
  assert.equal(days.length, 60);
  assert.deepEqual(days.slice(0, 3), ["2026-10-20", "2026-10-21", "2026-10-22"]);
  assert.equal(days.at(-1), "2026-12-18");
  assert.deepEqual(analysisMarketDays(issue("2026-12-18")), days);
  assert.deepEqual(analysisMarketDays({ issues: [] }), []);
});

test("keep the oldest issue's prior-day figures without adding a chart point", () => {
  const issues = Array.from({ length: 60 }, (_, i) =>
    issue(new Date(Date.parse("2026-12-18") - i * 86400000).toISOString().slice(0, 10)));
  const days = analysisMarketDays({ issues });
  assert.equal(days.length, 61);
  assert.deepEqual(days.slice(0, 2), ["2026-10-19", "2026-10-20"]);
  assert.deepEqual(days, marketDays({ issues }));
  assert.equal(marketLookback(days[0], Date.parse("2026-12-19T02:49:00Z")), 62);
  assert.equal(marketLookback(days[0], Date.parse("2026-12-20T23:59:59Z")), 63);
});

test("compare raw figures before rounding the displayed values", () => {
  assert.deepEqual(dailyChange(0.001359937082703625, 0.0013222586052555202), { direction: "up", amount: "2.85%" });
  assert.deepEqual(dailyChange(66243093.85898999, 64637096.24803965), { direction: "up", amount: "2.48%" });
  assert.deepEqual(dailyChange(94.30917537928278, 96.19862935104194), { direction: "down", amount: "1.96%" });
  assert.deepEqual(dailyChange(99, 99), { direction: "flat", amount: "0.00%" });
  assert.deepEqual(dailyChange(99.999, 100), { direction: "down", amount: "<0.01%" });
  assert.deepEqual(dailyChange(100.001, 100), { direction: "up", amount: "<0.01%" });
});

test("never infer a change from a missing or invalid figure", () => {
  for (const value of [null, undefined, NaN, 0, -1, Infinity]) {
    assert.equal(dailyChange(12, value), null);
    assert.equal(dailyChange(value, 12), null);
  }
});

test("include the oldest issue's comparison day across calendar boundaries", () => {
  assert.deepEqual(marketDays(issue("2027-01-01")), ["2026-12-31", "2027-01-01"]);
  assert.deepEqual(marketDays({ issues: [issue("2028-03-01")] }), ["2028-02-29", "2028-03-01"]);
  assert.deepEqual(marketDays({ issues: [] }), []);
});

test("use the preceding calendar day after gaps and deduplicate shared dates", () => {
  const issues = ["2026-12-17", "2026-12-16", "2026-12-12"].map(issue);
  assert.deepEqual(marketDays({ issues }), [
    "2026-12-11", "2026-12-12", "2026-12-15", "2026-12-16", "2026-12-17",
  ]);
});

test("match the closing price, opening cap and Explorer's local calendar date across years", () => {
  const chart = {
    prices: [[start, 1], [end, 2], [end + 500, 3]],
    market_caps: [[start, 25e6], [end, 30e6]],
  };
  const stats = { data: [hashRow(start / 1000, 42e12), hashRow(explorerStart, 95.5e12)] };
  assert.deepEqual(matchFigures(day, chart, stats), {
    closeUsd: 2, marketCapUsd: 25e6, hashRatePhs: 95.5,
  });
});

test("ignore intraday prices, invalid amounts and adjacent days", () => {
  const chart = { prices: [[end - 1, 2], [end + 1, 3]], market_caps: [[start, 0]] };
  const stats = { data: [hashRow(explorerStart - 86400, 70e12), hashRow(explorerStart, -1)] };
  assert.deepEqual(matchFigures(day, chart, stats), {
    closeUsd: null, marketCapUsd: null, hashRatePhs: null,
  });
});

test("retain available figures for the same date if a source is unavailable", () => {
  const previous = { closeUsd: 2, marketCapUsd: 25e6, hashRatePhs: null };
  const stats = { data: [hashRow(explorerStart, 90e12)] };
  assert.deepEqual(matchFigures(day, null, stats, previous), { ...previous, hashRatePhs: 90 });
});

test("Weekly fills only missing Sunday figures across years and retries only the incomplete feed", async () => {
  const first = "2026-12-27", last = "2027-01-03";
  const saved = {
    [first]: { closeUsd: 1, marketCapUsd: 20e6, hashRatePhs: 92 },
    [last]: { closeUsd: null, marketCapUsd: 22e6, hashRatePhs: null },
  };
  const original = structuredClone(saved), waits = [], warnings = [];
  let charts = 0, stats = 0;
  const rows = await weeklyMarkets(last, saved, {
    request: async url => {
      if (url.includes("coingecko")) {
        charts++;
        return { prices: [[Date.parse("2026-12-28"), 99], [Date.parse("2027-01-04"), 2]],
          market_caps: [[Date.parse(last), 100e6]] };
      }
      if (++stats === 1) return null;
      return { data: [hashRow(Date.parse(last + "T00:00:00+08:00") / 1000, 95e12)] };
    },
    wait: async time => waits.push(time), warn: text => warnings.push(text),
  });
  assert.deepEqual(saved, original);
  assert.deepEqual(rows, { [first]: saved[first], [last]: { closeUsd: 2, marketCapUsd: 22e6, hashRatePhs: 95 } });
  assert.deepEqual([charts, stats, waits, warnings], [1, 2, [1000], []]);
  assert.deepEqual(await weeklyMarkets(last, rows, { request: () => assert.fail("cache hit") }), rows);
});

test("Weekly reports the exact missing comparison after bounded retries and never substitutes a nearby day", async () => {
  const saved = { closeUsd: 1, marketCapUsd: 20e6, hashRatePhs: 92 };
  const warnings = [];
  let attempts = 0;
  const rows = await weeklyMarkets("2027-01-03", {
    "2026-12-27": { ...saved, closeUsd: null }, "2027-01-03": saved,
  }, {
    request: async url => {
      assert.match(url, /coingecko/);
      attempts++;
      return { prices: [[Date.parse("2026-12-27"), 99]] };
    },
    wait: async () => {}, warn: text => warnings.push(text),
  });
  assert.equal(attempts, 3);
  assert.equal(rows["2026-12-27"].closeUsd, null);
  assert.deepEqual(rows["2027-01-03"], saved);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /2026-12-27 closeUsd$/);
});
