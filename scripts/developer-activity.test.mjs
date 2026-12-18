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
    leaders: {
      day: { people, repos: projects },
      week: { people: people.toReversed(), repos: projects.toReversed() },
    },
    news: repos.map(repo => ({ ...repo, desc: "New on Fiber. Another sentence." })),
  };
}

test("retains Pulse order for both periods and distinguishes independent owners from organisations", () => {
  const data = state();
  const result = parseDeveloperActivity(data);
  assert.equal(result.asOf, data.now);
  assert.deepEqual(result.day.people, ["user0", "user1", "user2", "user3", "user4"]);
  assert.equal(result.week.people[0], "user6");
  assert.deepEqual(result.day.projects, [
    { repo: "alice/project", organisation: null },
    { repo: "nervosnetwork/fiber", organisation: "Nervos core" },
    { repo: "team/demo", organisation: "team" },
  ]);
  assert.deepEqual(result.week.projects, result.day.projects.toReversed());
  assert.equal(result.news[0].organisation, null);
  assert.equal(result.news[0].description, "New on Fiber.");
  assert.doesNotMatch(JSON.stringify(result), /avatar/);
});

test("limits daily and weekly rankings to five, and shares one list of three recent projects", () => {
  const data = state();
  const rows = Array.from({ length: 8 }, (_, index) => ["team/item-" + index, index]);
  data.leaders.day.repos = rows;
  data.leaders.week.repos = rows.toReversed();
  data.news = rows.map(([name]) => ({ name, group: "team" }));
  const result = parseDeveloperActivity(data);
  assert.equal(result.day.projects.length, 5);
  assert.equal(result.week.projects.length, 5);
  assert.deepEqual(result.news.map(item => item.repo), ["team/item-0", "team/item-1", "team/item-2"]);
  assert.equal(result.news[0].description, "");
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
