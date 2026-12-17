import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";
import { editionArtworkPath } from "../lib/edition-artwork.ts";
import { checkArtwork, checkPublication, illustrationPrompt, publicationFiles } from "./edition-artwork.mjs";

const day = 86_400_000;
const today = Math.floor(Date.now() / day) * day;
const midnight = daysAgo => new Date(today - daysAgo * day).toISOString();
const url = "https://talk.nervos.org/t/123";
const cover = { headline: "Fiber opens a channel", alt: "A red packet travels between two nodes." };
const issue = {
  windowStart: midnight(1), windowEnd: midnight(0), generatedAt: midnight(0), cover,
  sources: ["x", "nervos-talk"], featuredDiscussions: [],
  highlights: [{ category: "Protocol & Infrastructure", detail: "Fiber opened a test channel.", urls: [url] }],
};
const empty = { issues: [] };

function validate(action, base, candidate, posts = [{ id: "nervos-talk:123", url }], error) {
  const evidence = {
    window: { startInclusive: issue.windowStart, endExclusive: issue.windowEnd },
    sources: [{ source: "x", evidence: [] }, { source: "nervos-talk", evidence: posts }],
  };
  const dir = mkdtempSync(join(tmpdir(), "edition-validation-"));
  try {
    const files = [base, candidate, evidence].map((data, i) => {
      const path = join(dir, i + ".json");
      writeFileSync(path, JSON.stringify(data));
      return path;
    });
    const script = join(import.meta.dirname, "validate-discussion-summary.mjs");
    const result = spawnSync(process.execPath, [script, action, ...files], { encoding: "utf8" });
    if (error) {
      assert.equal(result.status, 1);
      return assert.match(result.stderr, error);
    }
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("append a dated cover, preserve legacy issues and drop only expired issues", () => {
  const legacy = { ...issue, windowStart: midnight(2), windowEnd: midnight(1) };
  delete legacy.cover;
  const expired = { ...issue, windowStart: midnight(discussionSummaryArchiveDays + 1), windowEnd: midnight(discussionSummaryArchiveDays) };
  const base = { issues: [legacy, expired] };
  const archive = validate("--append", base, issue);
  assert.deepEqual(archive.issues, [issue, legacy]);
  assert.deepEqual(publicationFiles(base, archive), {
    add: ["public" + editionArtworkPath(issue.windowStart)],
    remove: ["public" + editionArtworkPath(expired.windowStart)],
  });
  assert.deepEqual(publicationFiles(base, { issues: [legacy] }).add, []);
  assert.equal(editionArtworkPath(issue.windowStart), "/press/lead-" + midnight(1).slice(0, 10) + ".png");
  assert.equal(validate("--compare-base", base, archive).issues, 2);
});

test("new stories require a valid cover and verified sources", () => {
  const missing = { ...issue, cover: undefined };
  validate("--append", empty, missing, undefined, /Provide a cover/);
  validate("--compare-base", empty, { issues: [missing] }, undefined, /Provide a cover/);
  validate("--append", empty, issue, [], /cited link/);
  for (const invalid of [{ ...cover, alt: " " }, { ...cover, headline: "x".repeat(101) }, { ...cover, src: "other.png" }]) {
    validate("--append", empty, { ...issue, cover: invalid }, undefined, /cover needs/);
  }
});

test("an issue without a lead cannot carry artwork", () => {
  const quiet = { ...issue, highlights: [] };
  validate("--append", empty, quiet, [], /cover needs/);
  const archive = validate("--append", empty, { ...quiet, cover: undefined }, []);
  assert.equal(validate("--compare-base", empty, archive, []).highlights, 0);
  assert.deepEqual(publicationFiles(empty, archive), { add: [], remove: [] });
});

test("the brief quotes only the lead and preserves dollar amounts literally", () => {
  const detail = "A $20,000 prize and a $& string.";
  const brief = illustrationPrompt("Context {{LEAD}}", cover.headline, detail);
  assert.deepEqual(JSON.parse(brief.slice(8)), { headline: cover.headline, detail });
  assert.throws(() => illustrationPrompt("{{LEAD}}", cover.headline, ""), /Top Story/);
});

test("the daily diff cannot omit the asset or include unrelated files", async () => {
  const archive = "data/discussion-summary.json";
  const plan = publicationFiles(empty, { issues: [issue] });
  await assert.rejects(checkPublication(plan, [archive]), /Expected exactly/);
  await assert.rejects(checkPublication(plan, [archive, ...plan.add, "README.md"]), /Expected exactly/);
  await assert.rejects(checkPublication(plan, [archive, "public/press/lead-2000-01-01.png"]), /Expected exactly/);
  await checkArtwork(join(import.meta.dirname, "../public/press/ckb-full-nodes.png"));
  await assert.rejects(checkArtwork(import.meta.filename), /PNG/);
});
