import assert from "node:assert/strict";
import test from "node:test";
import { analysisDays, analysisStart, analysisWindowDays, snapshotForDate } from "../lib/analysis.ts";
import { discussionRetentionDays } from "../lib/discussion-window.ts";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";

const utc = offset => new Date(Date.parse("2026-12-18") + offset * 86_400_000).toISOString();
const issue = (offset, names = ["Fiber payments"], options = {}) => ({
  windowStart: utc(offset),
  windowEnd: utc(offset + 1),
  sentiment: {
    partial: true,
    today: {
      sample: 8,
      sources: ["x", "telegram"],
      mood: { positive: 50, neutral: 50, negative: 0 },
      topics: names.map(name => ({ name, trend: "down" })),
      ...options,
    },
    week: { sample: 900, sources: ["reddit"], topics: [{ name: "Weekly only" }] },
  },
});

test("the first comparable day excludes earlier editions and keeps the archive route date", () => {
  assert.equal(analysisStart, "2026-12-18");
  assert.deepEqual(analysisDays([]), []);
  assert.deepEqual(analysisDays([issue(-1)]), []);
  assert.deepEqual(analysisDays([issue(-1), issue(0)]), [{
    date: "2026-12-18", issueDay: "2026-12-19", sample: 8, partial: true,
    sources: ["x", "telegram"], mood: { positive: 50, neutral: 50, negative: 0 },
    topics: [{ name: "Fiber payments", rank: 1, previousRank: null }], previousAvailable: false,
  }]);
});

test("sort by UTC day, compare adjacent ranks by name, and ignore the weekly trend", () => {
  const latest = issue(1, ["FIBER  Payments", "CKB DAO", "Pockets"]);
  latest.sentiment.partial = false;
  const [before, after] = analysisDays([latest, issue(0, ["ckbdao", "Fiber payments"])]);
  assert.equal(before.date, "2026-12-18");
  assert.equal(after.date, "2026-12-19");
  assert.equal(after.previousAvailable, true);
  assert.equal(after.partial, false);
  assert.deepEqual(after.topics, [
    { name: "FIBER  Payments", rank: 1, previousRank: 2 },
    { name: "CKB DAO", rank: 2, previousRank: 1 },
    { name: "Pockets", rank: 3, previousRank: null },
  ]);
});

test("missing issues, absent sentiment and explicit zero samples stay distinct", () => {
  const noAnalysis = { ...issue(3), sentiment: undefined };
  const zero = issue(5, [], { mood: null, sources: [], sample: 0 });
  const days = analysisDays([issue(0), issue(2), noAnalysis, issue(4), zero, issue(6)]);
  assert.equal(days.length, 7);
  assert.equal(days[1].date, "2026-12-19");
  assert.equal(days[1].issueDay, null);
  assert.equal(days[3].issueDay, "2026-12-22");
  assert.equal(days[5].sample, 0);
  for (const i of [1, 3]) {
    assert.equal(days[i].sample, null);
    assert.equal(days[i].mood, null);
    assert.deepEqual(days[i].sources, []);
    assert.deepEqual(days[i].topics, []);
  }
  for (const i of [2, 4, 6]) {
    assert.equal(days[i].previousAvailable, false);
    assert.equal(days[i].topics[0].previousRank, null);
  }
});

test("a day with no mood can still provide a ranking, but a missing ranking cannot", () => {
  const days = analysisDays([issue(0, ["Fiber payments"], { sample: 3, mood: null }), issue(1), issue(2, []), issue(3)]);
  assert.equal(days[0].mood, null);
  assert.equal(days[1].topics[0].previousRank, 1);
  assert.equal(days[3].previousAvailable, false);
});

test("show up to 60 consecutive days ending on the newest issue, independent of the clock", () => {
  assert.equal(analysisWindowDays, 60);
  assert.equal(discussionRetentionDays, analysisWindowDays);
  assert.equal(discussionSummaryArchiveDays, analysisWindowDays);
  const days = analysisDays([issue(60), issue(0), issue(1)]);
  assert.equal(days.length, 60);
  assert.equal(days[0].date, "2026-12-19");
  assert.equal(days[0].topics[0].previousRank, 1);
  assert.equal(days.at(-1).date, utc(60).slice(0, 10));
  assert.equal(days.at(-1).previousAvailable, false);
  assert.equal(analysisDays([issue(2)]).length, 3);
});

import { reportingDates, editionBreakdown, priceSeries } from "../lib/analysis.ts";

test("start and end include seven, thirty or sixty complete UTC days, even across years", () => {
  assert.equal(reportingDates("2027-02-15", 60)[0], "2026-12-18");
  assert.equal(reportingDates("2027-01-01", 7)[0], "2026-12-26");
  assert.equal(reportingDates("2027-01-16", 30)[0], "2026-12-18");
  assert.equal(reportingDates("2027-01-16", 30).at(-1), "2027-01-16");
});

test("one cross-platform story counts once, with no counts inferred for a missing edition", () => {
  const dates = [0, 1, 2, 3].map(i => utc(i).slice(0, 10));
  const rows = editionBreakdown([
    {...issue(0), highlights: [{ category: "Others", urls: ["one", "two"] }]},
    {...issue(2), highlights: []}, {...issue(3), highlights: [{detail: "Legacy"}]},
  ], dates);
  assert.deepEqual(rows.map(row => row.stories?.length), [1, undefined, 0, undefined]);
  assert.equal(rows[0].issueDay, "2026-12-19");
});

test("price and net sentiment match on UTC day and retain independent gaps and a true zero", () => {
  const dates = [-1, 0, 1, 2].map(n => utc(n).slice(0, 10));
  const history = analysisDays([issue(-1), issue(0), issue(2, [], { mood: { positive: 40, neutral: 20, negative: 40 } })]);
  const series = priceSeries(dates, history, d => d === dates[1] ? null : {closeUsd: .002});
  assert.deepEqual(series.map(s => s.balance), [null, 50, null, 0]);
  assert.deepEqual(series.map(s => s.close), [.002, null, .002, .002]);
});

test("an activity date selects only that day's edition, including pre-comparison snapshots", () => {
  const issues = [issue(1, ["Today"]), issue(0, ["First"]), issue(-1, ["Old scope"]), { ...issue(-2), sentiment: undefined }];
  const trend = analysisDays(issues);
  const snapshot = date => snapshotForDate(date, trend, issues);
  assert.deepEqual(trend.map(day => day.date), ["2026-12-18", "2026-12-19"]);
  const older = snapshot("2026-12-17");
  assert.equal(older.issueDay, "2026-12-18");
  assert.equal(older.topics[0].name, "Old scope");
  assert.equal(older.sample, 8);
  assert.equal(older.previousAvailable, false);
  assert.equal(snapshot("2026-12-18").previousAvailable, false);
  assert.equal(snapshot("2026-12-19").previousAvailable, true);
  assert.equal(snapshot("2026-12-16").issueDay, "2026-12-17");
  for (const date of ["2026-12-16", "2026-12-15"]) {
    assert.equal(snapshot(date).date, date);
    assert.equal(snapshot(date).mood, null);
    assert.deepEqual(snapshot(date).topics, []);
  }
  assert.equal(snapshot("2026-12-15").issueDay, null);
});

test("a chart gap cannot pull in the newest edition or a weekly summary", () => {
  const issues = [issue(4), issue(2, ["Limited"], { sample: 3, mood: null }), issue(0)];
  const trend = analysisDays(issues);
  const limited = snapshotForDate("2026-12-20", trend, issues);
  assert.equal(limited.mood, null);
  assert.equal(limited.topics[0].name, "Limited");
  const gap = snapshotForDate("2026-12-19", trend, issues);
  assert.equal(gap.issueDay, null);
  assert.equal(gap.sample, null);
  assert.deepEqual(gap.topics, []);
});
