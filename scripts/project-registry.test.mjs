import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import registry from "../data/project-registry.json" with { type: "json" };
import { projectSpotlight, createProjectMatcher, namedProjects } from "../lib/project-spotlight.ts";
import { appendDiscoveries, discoveryReview } from "./discover-projects.mjs";
import { validateRegistry, validateAppend, registryPath, serializeRegistry } from "./project-registry.mjs";

const day = "2026-12-28";
const source = "https://talk.nervos.org/t/87654";
const proposal = { name: "Example Relay", aliases: ["示例中继", "ExampleRelayCKB"], sources: [source] };

test("discovery keeps co-mentions and old-topic replies but excludes private chat and other days", () => {
  const input = { end: day, items: [
    { day, source: "x", url: "https://x.com/demo/status/1", text: "QuotaCell and Example Relay" },
    { day, source: "reddit", url: "https://www.reddit.com/r/ckb/comments/abc/", text: "Example Relay" },
    { day, source: "nervos-talk", url: source + "/3", context: "Earlier topic", text: "Progress" },
    { day, source: "telegram", text: "private", author: "user123", id: "secret" },
    { day: "2026-12-27", source: "x", url: "https://x.com/demo/status/2", text: "unrelated" },
  ] };
  const review = discoveryReview(day, input, [{ name: "demo/relay" }, {name: "Demo/Relay"}],
    [{ date: day, paragraphs: ["Approved public paragraph"] }]);
  assert.deepEqual(review.records.map(r => r.source), ["x", "reddit", "nervos-talk", "telegram", "pulse"]);
  assert.deepEqual(review.records[0].known, ["QuotaCell"]);
  assert.match(review.records[2].text, /Progress/);
  assert.doesNotMatch(JSON.stringify(review), /private|secret|user123|unrelated/);
  assert.throws(() => discoveryReview("2026-12-29", input), /frozen/);
});

test("new names rescan the entire 60-day window while membership outlives mentions", () => {
  const next = appendDiscoveries(registry, day, [proposal]);
  const match = createProjectMatcher(next);
  const post = (n, publishedAt, title) => ({ publishedAt, title, source: "x", url: "https://x.com/demo/status/" + n });
  const posts = [post(1, "2026-10-29", "Example Relay outside"), post(2, "2026-10-30", "Example-Relay"),
    post(3, day, "示例中继与ExampleRelayCKB"), post(4, day, "示例中继与ExampleRelayCKB")];
  assert.equal(projectSpotlight(posts, [], day, 60).rows.length, 0);
  const { rows } = projectSpotlight(posts, [], day, 60, [], match);
  assert.deepEqual(rows.map(r => [r.name, r.current.length, r.daily[0], r.daily[59]]), [["Example Relay", 2, 1, 1]]);
  assert.equal(projectSpotlight(posts, [], "2027-03-01", 60, [], match).rows.length, 0);
  assert.ok(match("@ExampleRelayCKB").has(proposal.name));
  assert.deepEqual([...namedProjects("Cais7 and Sorus")], ["Cais 7", "Sorus"]);
});

test("only verified rows and distinct new aliases can extend the registry", () => {
  validateRegistry(registry);
  assert.equal(appendDiscoveries(registry, day, []), registry);
  const alias = { ...proposal, name: "QuotaCell", aliases: ["ExampleQuotaHandle"] };
  const next = appendDiscoveries(registry, day, [alias]);
  assert.deepEqual([...createProjectMatcher(next)("Quota Cell @ExampleQuotaHandle")], ["QuotaCell"]);
  for (const fields of [
    { name: "Quota-Cell" }, { name: "CKB" }, { aliases: ["PocketNodeCKB"] }, { aliases: ["ExampleRelay"] },
    { aliases: ["Fiber"] }, { note: "private" }, { sources: [] }, { sources: ["https://t.me/channel/1"] },
    { sources: ["https://github.com/lusocryptolabs/Sorus"] }, { sources: [source + "?token=private"] },
  ]) assert.throws(() => appendDiscoveries(registry, day, [{ ...proposal, ...fields }]));
  assert.throws(() => validateAppend(registry, { ...next, seed: next.seed.slice(1) }, day));
  assert.throws(() => validateAppend(registry, { ...next, entries: next.entries.slice(1) }, day));
  assert.throws(() => validateAppend(registry, next, "2026-12-29"));
});

test("daily CI permits only an append for a new issue, never a correction or extra path", () => {
  const cwd = mkdtempSync(join(tmpdir(), "project-registry-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    git("init", "-q");
    mkdirSync(join(cwd, "data"));
    const write = data => writeFileSync(join(cwd, registryPath), serializeRegistry(data));
    write(registry);
    git("add", registryPath);
    const tree = git("write-tree");
    write(appendDiscoveries(registry, day, [proposal]));
    const base = "base.json", archive = "data/discussion-summary.json";
    const issue = d => ({ windowStart: d + "T00:00:00.000Z" });
    writeFileSync(join(cwd, base), JSON.stringify({ issues: [issue("2026-12-27")] }));
    const run = (d, extra = "") => {
      writeFileSync(join(cwd, archive), JSON.stringify({ issues: [issue(d)] }));
      return spawnSync(process.execPath, [join(import.meta.dirname, "edition-artwork.mjs"), "--check", base, archive],
        { cwd, input: archive + "\0" + registryPath + "\0" + extra, env: { ...process.env, BASE_SHA: tree }, encoding: "utf8" });
    };
    const ok = run(day);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(run("2026-12-27").stderr, /new edition/);
    assert.match(run(day, "unexpected.json\0").stderr, /Expected exactly/);
    assert.match(run("2026-12-29").stderr, /reporting day/);
    write({ ...registry, entries: [] });
    assert.match(run(day).stderr, /Only append/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
