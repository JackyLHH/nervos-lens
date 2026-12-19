import assert from "node:assert/strict";
import test from "node:test";
import { parseDeveloperActivity } from "../lib/developer-activity.ts";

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
