import assert from "node:assert/strict";
import test from "node:test";
import { matchFigures } from "./edition-markets.mjs";

const day = "2026-12-31";
const start = Date.parse("2026-12-31T00:00:00Z");
const end = Date.parse("2027-01-01T00:00:00Z");
const explorerStart = Date.parse("2026-12-30T16:00:00Z") / 1000;
const hashRow = (time, rate) => ({
  attributes: { created_at_unixtimestamp: String(time), avg_hash_rate: String(rate) },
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
