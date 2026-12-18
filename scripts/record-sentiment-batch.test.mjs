import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const end = "2026-12-17";
const topics = { H: ["Hackathon", "ecosystem"], P: ["Token price", "market"], F: ["Payments", "other"] };
const text = "private source body";
const post = { day: end, id: "a", source: "telegram", text };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "record-review-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, "001.decisions.json");
  function run(items, choices, table = topics) {
    writeFileSync(join(dir, "001.input.json"), JSON.stringify({ end, items }));
    writeFileSync(join(dir, "topics.json"), JSON.stringify(table));
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "record-sentiment-batch.mjs"), dir, "001", choices],
      { encoding: "utf8" });
    assert.ok(!(result.stdout + result.stderr).includes(text));
    return result;
  }
  function reject(...args) {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.ok(!existsSync(output));
  }
  return { output, run, reject };
}

test("ordered codes use the original IDs, targets, promotion, confidence, repeats, skips and reviewed labels", t => {
  const f = fixture(t);
  const rows = ["f", "d", "c", "b", "e", "a"].map(id => ({ ...post, id }));
  rows[2] = { ...rows[2], source: "x", xAnalysis: {
    topics: ["Payments"], sentiment: "neutral", sentimentTarget: "ecosystem", confidence: "high",
  } };
  const result = f.run(rows, "H+! x g H,F0 P-*~ F?:repeat1");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(statSync(f.output).mode & 0o777, 0o600);
  const original = readFileSync(f.output, "utf8");
  assert.ok(!original.includes(text));
  const decisions = JSON.parse(original);
  assert.equal(decisions.end, end);
  const items = decisions.items;
  assert.deepEqual(items.map(i => i.id), rows.map(i => i.id));
  assert.equal(items[0].sentiment, "positive");
  assert.equal(items[0].confidence, 1);
  assert.deepEqual(items[1], { id: "d", skip: true });
  assert.deepEqual(items[2], { id: "c", useGrok: true });
  assert.deepEqual(items[3].topics, ["Hackathon", "Payments"]);
  assert.equal(items[3].sentimentTarget, "ecosystem");
  assert.equal(items[3].sentiment, "neutral");
  assert.equal(items[4].sentiment, "negative");
  assert.equal(items[4].sentimentTarget, "market");
  assert.equal(items[4].isPromotion, true);
  assert.equal(items[4].confidence, 0.62);
  assert.equal(items[5].sentiment, null);
  assert.equal(items[5].sentimentTarget, "other");
  assert.equal(items[5].duplicateGroup, "repeat1");
  assert.match(f.run(rows, "x x x x x x").stderr, /already exist/);
  assert.equal(readFileSync(f.output, "utf8"), original);
});

test("headlines cannot cast a vote, including a neutral one", t => {
  const f = fixture(t);
  const rows = [{ ...post, source: "reddit" }, { ...post, id: "b", source: "nervos-talk" }];
  f.reject(rows, "P0 x");
  f.reject(rows, "x H+");
  assert.equal(f.run(rows, "P? H?").status, 0);
  const data = JSON.parse(readFileSync(f.output, "utf8"));
  assert.deepEqual(data.items.map(i => i.sentiment), [null, null]);
});

test("reject invalid IDs, counts, topic definitions and choice syntax before writing", t => {
  const { reject } = fixture(t);
  reject([post, post], "x x");
  reject([{ ...post, id: "" }], "x");
  reject([post, { ...post, id: "b" }], "x");
  reject([post], "H+", { H: ["@name", "market"] });
  reject([post], "H+", { H: ["Hackathon", "unknown"] });
  for (const token of ["x x", "g", "Z+", "H+~!", "H**", "H,H0", "P,H,F,H+", "P-:"]) reject([post], token);
});
