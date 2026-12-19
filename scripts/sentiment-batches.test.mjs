import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compileSentiment } from "./compile-sentiment.mjs";

const end = "2026-12-17";
const earlier = "2026-12-12";
const secret = "never print this private content";
const row = (n, day = end) => ({
  id: "telegram:" + n, day, source: "telegram", author: "sender-" + n, text: secret,
  publishedAt: new Date(Date.parse(day) + n * 1000).toISOString(),
});
const label = ({ id }) => ({
  id, topics: ["Fiber"], sentiment: "positive", sentimentTarget: "ecosystem", confidence: 1,
  isPromotion: false, emotion: "optimism",
});

function fixture(t, items) {
  const folder = mkdtempSync(join(tmpdir(), "sentiment-batch-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const source = join(folder, "evidence.json");
  const dir = join(folder, "batches");
  const path = file => join(dir, file);
  const read = file => JSON.parse(readFileSync(path(file), "utf8"));
  const write = (file, data) => writeFileSync(path(file), JSON.stringify(data));
  const evidence = { end, gaps: ["partial"], partial: true, items };
  writeFileSync(source, JSON.stringify(evidence));
  function run(command, ...args) {
    const proc = spawnSync(process.execPath, [join(import.meta.dirname, "sentiment-batches.mjs"), command, source, dir, ...args],
      { encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    assert.ok(!(proc.stdout + proc.stderr).includes(secret));
    return proc;
  }
  function ok(...args) {
    const p = run(...args);
    assert.equal(p.status, 0, p.stderr);
    return JSON.parse(p.stdout);
  }
  function fails(pattern, ...args) {
    const p = run(...args);
    assert.equal(p.status, 1);
    assert.equal(p.stdout, "");
    assert.match(p.stderr, pattern);
  }
  return { dir, source, evidence, path, read, write, ok, fails };
}

test("default split reviews today first, preserving times and short conversations", t => {
  const rows = Array.from({ length: 33 }, (_, i) => row(i));
  rows[30].author = rows[29].author;
  const f = fixture(t, [row(39, earlier), ...rows.reverse()]);
  const s = f.ok("split");
  assert.equal(s.size, 30);
  assert.equal(s.total, 34);
  assert.equal(s.completed, 0);
  assert.deepEqual(s.batches.map(b => [b.day, b.count, b.state]), [[end, 29, "missing"], [end, 4, "missing"], [earlier, 1, "missing"]]);
  assert.deepEqual(f.read("002.input.json").items.map(i => i.id), ["telegram:29", "telegram:30", "telegram:31", "telegram:32"]);
  assert.equal(statSync(f.dir).mode & 0o777, 0o700);
  assert.equal(statSync(f.path("001.input.json")).mode & 0o777, 0o600);
  f.fails(/001.decisions.json.*002.decisions.json.*003.decisions.json/, "finish");
});

test("resume repairs a missing input and preserves completed decisions, including skips and reviewed Grok labels", t => {
  const rows = Array.from({ length: 7 }, (_, i) => row(i));
  rows.push(row(8, earlier));
  rows[0] = { ...rows[0], id: "x:90", source: "x", xAnalysis: { ...label(rows[0]), confidence: "high" } };
  const f = fixture(t, rows);
  const decide = item => item.source === "x" ? { id: item.id, useGrok: true }
    : item.day === earlier ? { id: item.id, skip: true } : label(item);
  const s = f.ok("split", "3");
  const complete = b => f.write(b.decisions, { end, items: f.read(b.input).items.map(decide).reverse() });
  complete(s.batches[0]);
  const original = f.read("001.decisions.json");
  unlinkSync(f.path("002.input.json"));
  assert.equal(f.ok("status").batches[1].problem, "002.input.json");
  assert.equal(f.ok("split").completed, 1);
  assert.deepEqual(f.read("001.decisions.json"), original);
  s.batches.slice(1).forEach(complete);
  assert.equal(f.ok("status").completed, s.batches.length);
  const actual = f.ok("finish");
  assert.deepEqual(actual, compileSentiment(f.evidence, { end, items: rows.map(decide) }));
  assert.equal(actual.today.mood.positive, 100);
  assert.equal(actual.week.sample, 7);
});

test("duplicates and repeated speakers across batches use the full-window weighting and threshold", t => {
  const rows = Array.from({ length: 7 }, (_, i) => row(i));
  rows[5].author = rows[1].author;
  const f = fixture(t, rows);
  const decisions = rows.map(label);
  decisions[0].duplicateGroup = decisions[6].duplicateGroup = "repeated";
  decisions[2].sentiment = "negative";
  const { batches } = f.ok("split", "2");
  for (const batch of batches) {
    const ids = f.read(batch.input).items.map(r => r.id);
    f.write(batch.decisions, { end, items: decisions.filter(d => ids.includes(d.id)) });
  }
  const actual = f.ok("finish");
  assert.deepEqual(actual, compileSentiment(f.evidence, { end, items: decisions }));
  assert.equal(actual.today.sample, 6);
  assert.deepEqual(actual.today.mood, { positive: 80, neutral: 0, negative: 20 });
});

test("rejects wrong dates, invalid labels, duplicate, missing, unknown and cross-batch IDs", t => {
  const rows = [row(1), row(2), row(3), row(4)];
  const f = fixture(t, rows);
  f.ok("split", "2");
  const [a, b, c, d] = rows.map(label);
  f.write("002.decisions.json", { end, items: [c, d] });
  for (const invalid of [{ end: earlier, items: [a, b] }, { end, items: [a, { ...b, sentiment: secret }] },
    { end, items: [a, { id: b.id, skip: true, useGrok: true }] },
    { end, items: [a, { ...b, confidence: undefined }] }, { end, items: [a, { ...b, emotion: {} }] },
    { end, items: [a, { ...b, topics: [] }] }, { end, items: [a, { ...b, topics: [" "] }] },
    { end, items: [a, a] }, { end, items: [a] }, { end, items: [a, b, c] },
    { end, items: [a, { id: secret, skip: true }] }, { end, items: [a, c] }]) {
    f.write("001.decisions.json", invalid);
    f.fails(/001.decisions.json/, "finish");
  }
  f.write("001.decisions.json", { end, items: [a, d] });
  f.write("002.decisions.json", { end, items: [c, b] });
  assert.deepEqual(f.ok("status").batches.map(b => b.state), ["invalid", "invalid"]);
  writeFileSync(f.path("001.decisions.json"), "[{\"" + secret);
  f.fails(/001.decisions.json.*002.decisions.json/, "finish");
});

test("a complete review attaches only its aggregate to the matching UTC draft", t => {
  const rows = [row(1), row(2)];
  const f = fixture(t, rows);
  f.ok("split");
  const draft = { windowStart: end + "T00:00:00.000Z", windowEnd: "2026-12-18T00:00:00.000Z", highlights: [] };
  const args = ["finish", "--issue", f.path("draft.json")];
  f.write("draft.json", draft);
  f.fails(/Missing or invalid/, ...args);
  f.write("001.decisions.json", { end, items: rows.map(label) });
  const attached = f.ok(...args);
  assert.deepEqual(attached, { ...draft, sentiment: f.ok("finish") });
  assert.deepEqual(f.read("draft.json"), draft);
  f.write("draft.json", attached);
  assert.deepEqual(f.ok(...args), attached);
  f.write("draft.json", { ...draft, sentiment: {} });
  f.fails(/different sentiment/, ...args);
  for (const field of ["windowStart", "windowEnd"]) {
    f.write("draft.json", { ...draft, [field]: earlier + "T00:00:00.000Z" });
    f.fails(/reviewed UTC day/, ...args);
  }
});

test("a quiet window has zero batches and no invented opinion", t => {
  const f = fixture(t, []);
  assert.deepEqual(f.ok("split").batches, []);
  const result = f.ok("finish");
  assert.equal(result.today.sample, 0);
  assert.equal(result.week.mood, null);
  assert.equal(result.partial, true);
});

test("detects changed evidence or batch size, altered input, orphan decisions and non-private directories", t => {
  const f = fixture(t, [row(1), row(2)]);
  f.fails(/Usage/, "split", "0");
  f.ok("split", "1");
  f.fails(/batch size changed/, "split", "2");
  const orig = f.read("001.input.json");
  f.write("001.input.json", { ...orig, items: [row(3)] });
  assert.equal(f.ok("status").batches[0].problem, "001.input.json");
  f.fails(/001.input.json/, "finish");
  f.write("001.input.json", orig);
  f.write("003.decisions.json", { end, items: [] });
  f.fails(/Unexpected batch/, "status");
  unlinkSync(f.path("003.decisions.json"));
  writeFileSync(f.source, JSON.stringify({ ...f.evidence, gaps: [] }));
  f.fails(/Evidence or batch size changed/, "finish");
  writeFileSync(f.source, JSON.stringify({ ...f.evidence, items: [row(1), row(1)] }));
  f.fails(/duplicate evidence/, "split");
  writeFileSync(f.source, JSON.stringify(f.evidence));
  symlinkSync(f.source, f.path("001.decisions.json"));
  assert.equal(f.ok("status").batches[0].state, "invalid");
  chmodSync(f.dir, 0o755);
  f.fails(/private directory/, "split");
});

test("only an explicit --issue DRAFT --link-topics request can add links", t => {
  const f = fixture(t, []);
  f.ok("split");
  for (const args of [
    ["status", "--link-topics"], ["split", "--link-topics"], ["finish", "--link-topics"],
    ["finish", "--issue", "--link-topics"], ["finish", "--link-topics", "--issue", "draft.json"],
    ["finish", "--issue", "draft.json", "--other"], ["finish", "--issue", "draft.json", "--link-topics", "--link-topics"],
  ]) f.fails(/Usage/, ...args);
});

test("opt-in links only reviewed, cited same-day material and respects editorial overrides", t => {
  const url = "https://x.com/example/status/123";
  const other = "https://talk.nervos.org/t/111/2";
  const rows = [
    { ...row(1), id: "x:123", source: "x", url, xAnalysis: { ...label(row(1)), confidence: "high" } },
    { ...row(2), id: "x:456", source: "x", url: "https://x.com/example/status/456" },
    { ...row(3, earlier), source: "nervos-talk", url: other },
    { ...row(4), url: other },
    { ...row(5), id: "nervos-talk:5", source: "nervos-talk", url: other },
    { ...row(6), id: "nervos-talk:6", source: "nervos-talk", url: other },
    { ...row(7), id: "nervos-talk:7", source: "nervos-talk", url: "https://talk.nervos.org/t/123" },
  ];
  const f = fixture(t, rows);
  for (const batch of f.ok("split").batches) {
    const items = f.read(batch.input).items.map(r => {
      if (r.xAnalysis) return { id: r.id, useGrok: true };
      if (r.id === "nervos-talk:6") return { id: r.id, skip: true };
      if (r.id === "nervos-talk:7") return { ...label(r), topics: ["Wallets"] };
      return { ...label(r), confidence: r.id === "nervos-talk:5" ? 0 : 1 };
    });
    f.write(batch.decisions, { end, items });
  }
  const draft = { windowStart: end + "T00:00:00.000Z", windowEnd: "2026-12-18T00:00:00.000Z",
    highlights: [{ urls: [url, other, rows[6].url] }] };
  const base = ["finish", "--issue", f.path("draft.json")];
  const link = [...base, "--link-topics"];
  const finish = (issue, args = link) => {
    f.write("draft.json", issue);
    return f.ok(...args);
  };
  const sentiment = f.ok("finish");
  assert.deepEqual(finish(draft, base), { ...draft, sentiment });
  const attached = finish(draft);
  const wallets = { name: "Wallets", sources: [rows[6].url] };
  assert.deepEqual(attached.discussionNotes, { topics: [{ name: "Fiber", sources: [url] }, wallets], followUps: [] });
  assert.deepEqual(finish(attached), attached);
  const manual = {
    topics: [{ name: "FIBER", sources: ["telegram:0123456789abcdef"] }],
    followUps: [{ id: "review", question: "Is the fix ready?", status: "open", sources: [other] }],
  };
  const edited = { ...draft, discussionNotes: manual };
  assert.deepEqual(finish(edited, base), { ...edited, sentiment });
  assert.deepEqual(finish(edited), { ...edited, sentiment, discussionNotes: { ...manual, topics: [...manual.topics, wallets] } });
  for (const [name, ref, pattern] of [
    ["Unknown", url, /ranked topic/], ["Fiber", other, /reviewed same-day/],
    ["Fiber", rows[1].url, /cited same-day/], ["Fiber", "telegram:1", /public Telegram/],
  ]) {
    f.write("draft.json", { ...draft, discussionNotes: { ...manual, topics: [{ name, sources: [ref] }] } });
    f.fails(pattern, ...link);
  }
});

test("no automatic matches means no invented entries, and a cited question need not rank", t => {
  const f = fixture(t, [row(1, earlier)]);
  f.ok("split");
  f.write("001.decisions.json", { end, items: [label(row(1))] });
  const url = "https://talk.nervos.org/t/999";
  const draft = { windowStart: end + "T00:00:00.000Z", windowEnd: "2026-12-18T00:00:00.000Z",
    highlights: [{ urls: [url] }] };
  const args = ["finish", "--issue", f.path("draft.json"), "--link-topics"];
  const sentiment = f.ok("finish");
  f.write("draft.json", draft);
  assert.deepEqual(f.ok(...args), { ...draft, sentiment });
  const notes = { topics: [], followUps: [
    { id: "technical", question: "Has the patch been tested?", status: "open", sources: [url] },
  ] };
  f.write("draft.json", { ...draft, discussionNotes: notes });
  assert.deepEqual(f.ok(...args).discussionNotes, notes);
  notes.topics.push({ name: "Fiber", sources: ["telegram:0123456789abcdef"] });
  f.write("draft.json", { ...draft, discussionNotes: notes });
  assert.deepEqual(f.ok(...args).discussionNotes, notes);
  notes.followUps[0].sources = ["https://talk.nervos.org/t/123"];
  f.write("draft.json", { ...draft, discussionNotes: notes });
  f.fails(/cited same-day/, ...args);
});
