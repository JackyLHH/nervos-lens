import assert from "node:assert/strict";
import test from "node:test";
import { isEditionActivity, parseDeveloperActivity, weeklyDeveloperActivity } from "../lib/developer-activity.ts";
import { appendIssue } from "./validate-discussion-summary.mjs";

function state() {
  const now = "2026-12-18T02:00:00.000Z";
  const repos = [
    { name: "alice/project", group: "builders" },
    { name: "nervosnetwork/fiber", group: "nervosnetwork" },
    { name: "team/demo", group: "team" },
  ];
  const people = Array.from({ length: 7 }, (_, i) => ["user" + i, i, "https://example.org/avatar"]);
  const projects = repos.map(({ name }, i) => [name, i]);
  return {
    now, repos,
    leaders: { day: { people, repos: projects } },
    news: repos.map(repo => ({ ...repo, desc: "New on Fiber. Another sentence." })),
  };
}

test("retains the 24-hour Pulse order and distinguishes independent owners from organisations", () => {
  const data = state();
  const result = parseDeveloperActivity(data);
  assert.equal(result.asOf, data.now);
  assert.deepEqual(result.day.people, ["user0", "user1", "user2", "user3", "user4"]);
  assert.deepEqual(result.day.projects, [
    { repo: "alice/project", organisation: null },
    { repo: "nervosnetwork/fiber", organisation: "Nervos core" },
    { repo: "team/demo", organisation: "team" },
  ]);
  assert.equal(result.news[0].organisation, null);
  assert.equal(result.news[0].description, "New on Fiber.");
  assert.doesNotMatch(JSON.stringify(result), /avatar/);
});

test("weekly edition shows two frozen rankings and eight projects without daily descriptions", () => {
  const data = state();
  const weekly = weeklyDeveloperActivity({
    asOf: data.now, source: "https://pulse.lusocryptolabs.com/digest?p=week&lang=en",
    rankings: { ...data.leaders.day, reviewers: [["reviewer", 10]], merged: [["other", 2]] },
    news: Array.from({ length: 10 }, (_, i) => ({ name: "team/item-" + i, desc: "Only for Daily." })),
    groups: Object.fromEntries(data.repos.map(row => [row.name, row.group])),
  });
  assert.equal(weekly.asOf, data.now);
  assert.deepEqual(weekly.week, parseDeveloperActivity(data).day);
  assert.equal(weekly.news.length, 8);
  assert.equal(weekly.news[7].repo, "team/item-7");
  assert(weekly.news.every(row => row.description === ""));
});

test("returns only the daily top five and four newest distinct projects in the daily panel", () => {
  const data = state();
  const rows = Array.from({ length: 8 }, (_, index) => ["team/item-" + index, index]);
  data.leaders.day.repos = rows;
  data.leaders.week = { repos: rows.toReversed(), people: [] };
  data.news = rows.map(([name]) => ({ name, group: "team" }));
  data.news.splice(1, 0, null, { name: "invalid" }, { name: "Team/Item-0" });
  const result = parseDeveloperActivity(data);
  assert.equal(result.day.projects.length, 5);
  assert.equal(Object.hasOwn(result, "week"), false);
  assert.deepEqual(result.news.map(item => item.repo), ["team/item-0", "team/item-1", "team/item-2", "team/item-3"]);
  assert.equal(result.news[0].description, "");
});

test("uses Pulse's rolling month totals and ranks, without avatars or duplicate rows", () => {
  const data = state();
  data.leaders.month = {
    stats: { updates: 100, projects: 13, people: 15, ai: 5 },
    repos: [["a/fiber", 15], ["A/fiber", 14], ["b/fiber", 9], ["../path", 1]],
    people: [["bad login", 20], ["joe", 8, "private avatar URL"], ["kate", -1]],
  };
  assert.deepEqual(parseDeveloperActivity(data).month, {
    updates: 100, projects: 13, people: 15,
    repos: [{ name: "a/fiber", updates: 15 }, { name: "b/fiber", updates: 9 }],
    contributors: [{ name: "joe", updates: 8 }],
  });
  data.leaders.month.stats.updates = null;
  assert.equal(parseDeveloperActivity(data).month, undefined);
  assert.equal(parseDeveloperActivity(data).day.people.length, 5);
});

test("keeps a short list without duplicating projects or merging different owners", () => {
  const data = state();
  data.news = [{ name: "alice/demo" }, { name: "bob/demo" }, { name: "alice/demo" }, {}];
  assert.deepEqual(parseDeveloperActivity(data).news.map(item => item.repo), ["alice/demo", "bob/demo"]);
});

test("skips malformed names, allows quiet periods and rejects broken snapshots", () => {
  const data = state();
  data.leaders.day.people = [["@malformed"], [null], ["a/b"], ["valid-login"]];
  data.leaders.day.repos = [[null], ["a/../b"], ["a/.."], ["https://example.org"]];
  data.news = [];
  const result = parseDeveloperActivity(data);
  assert.deepEqual(result.day, { people: ["valid-login"], projects: [] });
  assert.deepEqual(result.news, []);
  assert.throws(() => parseDeveloperActivity({ ...data, now: "invalid" }));
  assert.throws(() => parseDeveloperActivity({ ...data, leaders: {} }));
});

const dayMs = 86_400_000;
const today = Math.floor(Date.now() / dayMs) * dayMs;
const iso = offset => new Date(today + offset).toISOString();
const draft = {
  windowStart: iso(-dayMs), windowEnd: iso(0), generatedAt: iso(0),
  sources: ["x", "nervos-talk"], highlights: [], featuredDiscussions: [],
};
const board = parseDeveloperActivity({ ...state(), now: iso(0) });

test("only a bounded daily Pulse projection from the publication day is eligible", () => {
  assert.equal(isEditionActivity(board, today), true);
  for (const change of [
    { asOf: iso(-1) }, { asOf: iso(dayMs) }, { asOf: "not a date" }, { month: {} }, { rawEvents: [] },
    { day: { ...board.day, extra: [] } }, { day: { ...board.day, people: ["user", "User"] } },
    { day: { ...board.day, people: ["not a login"] } }, { day: { ...board.day, people: ["a","b","c","d","e","f"] } },
    { day: { ...board.day, projects: [{ repo: "../file", organisation: null }] } },
    { news: [{ ...board.news[0], avatar: "private" }] }, { news: [{ ...board.news[0], description: "a".repeat(141) }] },
    { news: [board.news[0], board.news[0]] }, { news: [{ ...board.news[0], organisation: "bad\nlabel" }] },
  ]) assert.equal(isEditionActivity({ ...board, ...change }, today), false);
});

test("append retries a stale or failed source, freezes just the daily board, and reuses it on correction", async () => {
  let calls = 0;
  const options = { wait: async () => {}, fetchActivity: async () => {
    if (++calls === 1) throw new Error("temporarily unavailable");
    if (calls === 2) return { ...board, asOf: iso(-1) };
    return { ...board, month: { updates: 100 } };
  } };
  const archive = await appendIssue({ issues: [] }, draft, undefined, options);
  assert.deepEqual(archive.issues[0].developerActivity, board);
  const updated = await appendIssue(archive, { ...draft, overview: "A correction." }, undefined, options);
  assert.deepEqual(updated.issues[0].developerActivity, board);
  assert.equal(calls, 3);
  for (const developerActivity of [null, { ...board, news: [] }]) {
    await assert.rejects(appendIssue(archive, { ...draft, developerActivity }, undefined, options), /remove or replace/);
  }
});

test("an outage is explicit and recoverable, and a missed date never borrows a current board", async () => {
  const warnings = [];
  let calls = 0;
  const options = { wait: async () => {}, warn: message => warnings.push(message), fetchActivity: async () => {
    calls++;
    throw new Error("down");
  } };
  const gap = await appendIssue({ issues: [] }, draft, undefined, options);
  assert.equal(gap.issues[0].developerActivity, null);
  assert.equal(calls, 3);
  const restored = await appendIssue(gap, gap.issues[0], undefined, { fetchActivity: async () => board });
  assert.deepEqual(restored.issues[0].developerActivity, board);
  const late = { ...draft, windowStart: iso(-2 * dayMs), windowEnd: iso(-dayMs) };
  const backfill = await appendIssue({ issues: [] }, late, undefined, options);
  assert.equal(backfill.issues[0].developerActivity, null);
  assert.equal(calls, 3);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /Developer Activity unavailable/);
  await assert.rejects(appendIssue({ issues: [] }, { ...late, developerActivity: board }, undefined, options),
    /Invalid Developer Activity/);
});
