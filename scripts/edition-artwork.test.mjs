import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";
import { editionArtworkPath } from "../lib/edition-artwork.ts";
import { aggregateSentiment } from "./community-sentiment.mjs";
import { checkArtwork, checkPublication, illustrationPrompt, publicationFiles } from "./edition-artwork.mjs";

const day = 86_400_000;
const today = Math.floor(Date.now() / day) * day;
const midnight = daysAgo => new Date(today - daysAgo * day).toISOString();
const url = "https://talk.nervos.org/t/123";
const cover = { headline: "Fiber opens a channel", alt: "A red packet travels between two nodes." };
const legacyIssue = {
  windowStart: midnight(1), windowEnd: midnight(0), generatedAt: midnight(0), cover,
  sources: ["x", "nervos-talk"], featuredDiscussions: [],
  highlights: [{ category: "Protocol & Infrastructure", detail: "Fiber opened a test channel.", urls: [url] }],
};
const reportingDay = midnight(1).slice(0, 10);
const sentiment = aggregateSentiment({ end: reportingDay, items: [
  { source: "nervos-talk", id: "123", day: reportingDay, topics: ["Fiber"], sentiment: null, sentimentTarget: "ecosystem" },
] });
const developerActivity = { asOf: midnight(0), day: { projects: [], people: ["alice"] }, news: [] };
const issue = { ...legacyIssue, sentiment, developerActivity };
const empty = { issues: [] };

function validate(action, base, candidate, posts = [{ id: "nervos-talk:123", url }], error) {
  const evidence = {
    window: { startInclusive: issue.windowStart, endExclusive: issue.windowEnd },
    sources: [{ source: "x", evidence: [] }, { source: "nervos-talk", evidence: posts }],
  };
  const dir = mkdtempSync(join(tmpdir(), "edition-validation-"));
  try {
    const files = (posts === null ? [base, candidate] : [base, candidate, evidence]).map((data, i) => {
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
  const legacy = { ...legacyIssue, windowStart: midnight(2), windowEnd: midnight(1) };
  delete legacy.cover;
  const expired = { ...legacyIssue, windowStart: midnight(discussionSummaryArchiveDays + 1), windowEnd: midnight(discussionSummaryArchiveDays) };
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
  assert.equal(validate("--compare-base", base, { issues: [legacy] }, null).issues, 1);
});

test("CI requires an explicit Developer Activity result and disallows changes to frozen rankings", () => {
  const omitted = { ...issue, developerActivity: undefined };
  const missing = { issues: [{ ...issue, developerActivity: null }] };
  const published = { issues: [issue] };
  validate("--compare-base", empty, { issues: [omitted] }, null, /save Developer Activity/);
  assert.equal(validate("--compare-base", empty, missing, null).issues, 1);
  assert.equal(validate("--compare-base", missing, published, null).issues, 1);
  validate("--compare-base", published, missing, null, /cannot remove or replace/);
  validate("--compare-base", published, { issues: [omitted] }, null, /save Developer Activity/);
  validate("--compare-base", published, { issues: [{ ...issue, developerActivity: { ...developerActivity,
    day: { projects: [], people: ["bob"] } } }] }, null, /cannot remove or replace/);
});

test("publication and CI require sentiment on new editions and corrections to legacy news", () => {
  const incomplete = { ...legacyIssue, cover: { ...cover, headline: "Updated Fiber news" } };
  for (const base of [empty, { issues: [legacyIssue] }]) {
    validate("--append", base, incomplete, undefined, /Provide Community Sentiment/);
    validate("--compare-base", base, { issues: [incomplete] }, null, /Provide Community Sentiment/);
    const archive = validate("--append", base, issue);
    assert.equal(validate("--compare-base", base, archive, null).issues, 1);
  }
});

test("both nonempty periods require topics even when there is too little evidence for mood", () => {
  const missingDay = { ...issue, sentiment: aggregateSentiment({ end: reportingDay, items: [
    { source: "x", id: "1", day: midnight(2).slice(0, 10), topics: ["Fiber"], sentiment: null, sentimentTarget: "ecosystem" },
  ] }) };
  validate("--append", empty, missingDay, undefined, /reporting day/);
  validate("--compare-base", empty, { issues: [missingDay] }, null, /reporting day/);
  for (const key of ["today", "week"]) {
    assert.equal(sentiment[key].mood, null);
    const incomplete = { ...issue, sentiment: { ...sentiment, [key]: { ...sentiment[key], topics: [] } } };
    validate("--append", empty, incomplete, undefined, /Hot Topics/);
    validate("--compare-base", empty, { issues: [incomplete] }, null, /Hot Topics/);
  }
});

test("a correction cannot strip sentiment even if it removes the lead", () => {
  const base = { issues: [issue] };
  const quiet = { ...legacyIssue, highlights: [], cover: undefined };
  validate("--append", base, quiet, [], /cannot remove existing Community Sentiment/);
  validate("--compare-base", base, { issues: [quiet] }, null, /cannot remove existing Community Sentiment/);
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
  const quiet = { ...legacyIssue, highlights: [] };
  validate("--append", empty, quiet, [], /cover needs/);
  const archive = validate("--append", empty, { ...quiet, cover: undefined, developerActivity }, []);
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

function chunk(type, data = Buffer.alloc(0)) {
  const bytes = Buffer.alloc(12 + data.length);
  bytes.writeUInt32BE(data.length);
  bytes.write(type, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

const signature = Buffer.from("89504e470d0a1a0a", "hex");
const header = chunk("IHDR", Buffer.from("00000600000004000800000000", "hex"));
const raster = Buffer.alloc(1537 * 1024);
const idat = chunk("IDAT", deflateSync(raster));
const end = chunk("IEND");

function tempPng(t) {
  const dir = mkdtempSync(join(tmpdir(), "lead-validation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "new.png");
}

test("--verify returns the same blob id as git hash-object for a new PNG", t => {
  const file = tempPng(t);
  const data = deflateSync(raster);
  const png = Buffer.concat([signature, header, chunk("IDAT", data.subarray(0, 5)), chunk("IDAT", data.subarray(5)), end]);
  writeFileSync(file, png);
  const expected = spawnSync("git", ["hash-object", file], { encoding: "utf8" });
  assert.equal(expected.status, 0, expected.stderr);
  const script = join(import.meta.dirname, "edition-artwork.mjs");
  const result = spawnSync(process.execPath, [script, "--verify", file], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { gitBlobSha: expected.stdout.trim(), bytes: png.length });
});

test("rejects bad CRCs, malformed chunk order, invalid compression and broken scanlines", async t => {
  const file = tempPng(t);
  const damaged = Buffer.from(idat);
  damaged[10] ^= 1;
  const badFilter = Buffer.from(raster);
  badFilter[1537] = 5;
  for (const [parts, error] of [
    [[header, damaged, end], /CRC/],
    [[header, idat, end.subarray(0, -1)], /Truncated/],
    [[header, idat, end, end], /PNG end/],
    [[header, header, idat, end], /critical/],
    [[header, chunk("tEXt", Buffer.from("Title\0No raster")), end], /Incomplete/],
    [[header, idat, chunk("tEXt"), idat, end], /IDAT order/],
    [[header, chunk("IDAT", Buffer.from("bad deflate")), end], /compressed data/],
    [[header, chunk("IDAT", deflateSync(raster.subarray(1))), end], /scanlines/],
    [[header, chunk("IDAT", deflateSync(badFilter)), end], /filter/],
  ]) {
    writeFileSync(file, Buffer.concat([signature, ...parts]));
    await assert.rejects(checkArtwork(file), error);
  }
});

test("a press file is not its own duplicate, but a separate copy is rejected", async t => {
  const file = tempPng(t);
  const press = join(import.meta.dirname, "../public/press");
  const lead = readdirSync(press).find(name => name.startsWith("lead-") && name.endsWith(".png"));
  for (const name of ["ckb-full-nodes.png", lead].filter(Boolean)) {
    const original = join(press, name);
    await checkPublication({ add: [original], remove: [] }, ["data/discussion-summary.json", original]);
    copyFileSync(original, file);
    await assert.rejects(checkArtwork(file), /duplicates an existing PNG/);
    await assert.rejects(checkPublication({ add: [file], remove: [] }, ["data/discussion-summary.json", file]), /duplicates/);
  }
});
