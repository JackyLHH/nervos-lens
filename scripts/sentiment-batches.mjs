// Private review checkpoints. Only the result of finish belongs in the public issue.
import { createHash, randomUUID } from "node:crypto";
import { linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { compileSentiment } from "./compile-sentiment.mjs";
import { isDiscussionNotes } from "../lib/discussion-notes.ts";

class BatchError extends Error {}
function check(ok, message) {
  if (!ok) throw new BatchError(message);
}

function read(path) {
  check(lstatSync(path).isFile(), "Use regular files for private review.");
  return readFileSync(path, "utf8");
}

// Link a complete file into place without overwriting another reviewer's work.
function create(path, data) {
  const pending = path + "." + randomUUID() + ".tmp";
  writeFileSync(pending, JSON.stringify(data) + "\n", { mode: 0o600, flag: "wx" });
  try {
    linkSync(pending, path);
  } finally {
    unlinkSync(pending);
  }
}

function privateDirectory(path, createDir) {
  if (createDir && !lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { mode: 0o700 });
  const dir = lstatSync(path);
  const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
  const rel = relative(root, realpathSync(path));
  check(dir.isDirectory() && !(dir.mode & 0o077) && (rel.startsWith(".." + sep) || rel === ".." || isAbsolute(rel)),
    "Choose a private directory outside the repository.");
}

const validDay = day => typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day)
  && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

function plan({ end, items, gaps }, size) {
  check(validDay(end) && Array.isArray(items) && Array.isArray(gaps), "Invalid sentiment evidence.");
  const ids = new Set();
  for (const row of items) {
    check(validDay(row?.day) && row.day <= end && Date.parse(end) - Date.parse(row.day) <= 13 * 86_400_000,
      "Evidence is outside the reporting or comparison window.");
    check((typeof row.id === "string" && row.id.trim() || Number.isSafeInteger(row.id)) && !ids.has(String(row.id)),
      "Missing or duplicate evidence ID.");
    ids.add(String(row.id));
  }
  const sorted = [...items].sort((a, b) => b.day.localeCompare(a.day)
    || (a.publishedAt ?? "").localeCompare(b.publishedAt ?? ""));
  const batches = [];
  for (let start = 0; start < sorted.length;) {
    let stop = start + 1;
    while (stop < sorted.length && stop - start < size && sorted[stop].day === sorted[start].day) stop++;
    // Move a short run of consecutive messages to the next batch together.
    const limit = stop;
    while (stop > start && stop < sorted.length) {
      const prev = sorted[stop - 1], next = sorted[stop];
      if (next.day !== prev.day || next.source !== prev.source
        || (next.replyTo !== prev.id && !(next.author && next.author === prev.author))) break;
      stop--;
    }
    if (stop === start) stop = limit;
    const n = String(batches.length + 1).padStart(3, "0");
    batches.push({ input: n + ".input.json", decisions: n + ".decisions.json", items: sorted.slice(start, stop) });
    start = stop;
  }
  return batches;
}

// The aggregate compiler tolerates legacy labels. New checkpoints require
// one unambiguous decision and an explicit weight for every manual label.
function completeDecision(choice) {
  if (!choice || !Object.hasOwn(choice, "id")) return false;
  const keys = Object.keys(choice);
  if (choice.skip === true) return keys.length === 2;
  if (Object.hasOwn(choice, "duplicateGroup")
    && !(typeof choice.duplicateGroup === "string" && choice.duplicateGroup.trim())) return false;
  const fields = keys.filter(k => k !== "duplicateGroup");
  if (choice.useGrok === true) return fields.length === 2;
  return fields.length === 7 && Array.isArray(choice.topics) && choice.topics.length >= 1 && choice.topics.length <= 3
    && choice.topics.every(t => typeof t === "string" && t.trim())
    && ["positive", "negative", "neutral", null].includes(choice.sentiment)
    && ["market", "ecosystem", "other"].includes(choice.sentimentTarget)
    && typeof choice.emotion === "string" && choice.emotion.trim()
    && Number.isFinite(choice.confidence) && choice.confidence >= 0 && choice.confidence <= 1
    && typeof choice.isPromotion === "boolean";
}

function review(dir, batch, evidence, files, split) {
  const { input, decisions, items } = batch;
  const source = { end: evidence.end, items };
  const path = join(dir, input);
  if (!files.has(input) && split) create(path, source);
  try {
    if (!isDeepStrictEqual(JSON.parse(read(path)), source)) return { state: "invalid", problem: input };
  } catch {
    return { state: "invalid", problem: input };
  }
  if (!files.has(decisions)) return { state: "missing", problem: decisions };
  try {
    const choices = JSON.parse(read(join(dir, decisions)));
    if (!isDeepStrictEqual(Object.keys(choices).sort(), ["end", "items"]) || !choices.items.every(completeDecision)) {
      return { state: "invalid", problem: decisions };
    }
    // Enforce the same ID, Grok and public-label checks as the full compiler.
    // No batch percentages or rankings are carried into the final aggregation.
    compileSentiment({ ...evidence, items }, choices);
    return { state: "ready", labels: choices.items };
  } catch {
    return { state: "invalid", problem: decisions };
  }
}

// Match reviewed labels to links already selected for publication. Never
// copy the evidence rows or derive Telegram references from private messages.
function linkTopics(issue, sentiment, evidence, labels) {
  const cited = new Set(issue.highlights.flatMap(h => h.urls));
  const byId = new Map(evidence.items.map(row => [row.id, row]));
  const reviewed = new Set();
  const matches = new Map();
  for (const choice of labels) {
    const row = byId.get(choice.id);
    if (choice.skip || choice.confidence === 0 || row.day !== evidence.end
      || row.source === "telegram" || typeof row.url !== "string" || !cited.has(row.url)) continue;
    reviewed.add(row.url);
    for (const tag of choice.useGrok ? row.xAnalysis.topics : choice.topics) {
      const key = tag.trim().replace(/ +/g, " ").toLowerCase();
      if (!matches.has(key)) matches.set(key, new Set());
      matches.get(key).add(row.url);
    }
  }
  // Questions need a public source but need not appear in the sentiment sample.
  // The archive validator resolves Telegram keys against that day's public summary.
  const ranked = [...sentiment.today.topics, ...sentiment.week.topics];
  if (Object.hasOwn(issue, "discussionNotes")) {
    check(isDiscussionNotes(issue.discussionNotes, cited),
      "Use valid discussion notes with cited same-day sources or public Telegram references.");
    for (const topic of issue.discussionNotes.topics) {
      check(ranked.some(r => r.name.toLowerCase() === topic.name.toLowerCase()),
        "Each editorial topic must match a ranked topic for Today or Past 7 days.");
      check(topic.sources.every(ref => reviewed.has(ref) || ref.startsWith("telegram:")),
        "Each topic link must be a reviewed same-day source.");
    }
  }
  const topics = [...(issue.discussionNotes?.topics ?? [])];
  for (const { name } of ranked) {
    const key = name.toLowerCase();
    if (!matches.has(key) || topics.some(t => t.name.toLowerCase() === key)) continue;
    topics.push({ name, sources: [...matches.get(key)].slice(0, 12) });
  }
  return topics;
}

function main([action, input, dir, requested, ...rest]) {
  const split = action === "split";
  const link = rest.length === 2 && rest[1] === "--link-topics";
  const attach = action === "finish" && requested === "--issue" && rest[0]
    && !rest[0].startsWith("--") && (rest.length === 1 || link);
  check((split || action === "status" || action === "finish") && input && dir
    && (attach || (!rest.length && (requested === undefined || (split && /^[1-9]\d*$/.test(requested))))),
    "Usage: split INPUT PRIVATE_DIR [SIZE] | status INPUT PRIVATE_DIR | finish INPUT PRIVATE_DIR [--issue DRAFT [--link-topics]]");
  const raw = read(input);
  const evidence = JSON.parse(raw);
  privateDirectory(dir, split);
  const files = new Set(readdirSync(dir));
  const manifestPath = join(dir, "manifest.json");
  const existing = files.has("manifest.json") ? JSON.parse(read(manifestPath)) : null;
  const size = Number((split && requested) || existing?.size || 30);
  check(Number.isSafeInteger(size) && size > 0, "Choose a positive batch size.");
  const batches = plan(evidence, size);
  const manifest = { version: 1, end: evidence.end, size, sha256: createHash("sha256").update(raw).digest("hex") };
  if (existing || !split) {
    check(isDeepStrictEqual(existing, manifest), "Evidence or batch size changed, or manifest is missing. Use the original snapshot.");
  }
  const expected = new Set(batches.flatMap(b => [b.input, b.decisions]));
  for (const file of files) {
    if (/\.(input|decisions)\.json$/i.test(file)) {
      check(existing && expected.has(file), "Unexpected batch file. Use a dedicated directory for each evidence snapshot.");
    }
  }
  if (!existing) create(manifestPath, manifest);

  const labels = [];
  const summary = batches.map(batch => {
    const { state, problem, labels: choices } = review(dir, batch, evidence, files, split);
    if (choices) labels.push(...choices);
    return { input: batch.input, decisions: batch.decisions, day: batch.items[0].day, count: batch.items.length, state, problem };
  });
  const pending = summary.filter(b => b.state !== "ready");
  if (action === "finish") {
    check(!pending.length, "Missing or invalid batches: " + pending.map(b => b.problem).join(", "));
    const sentiment = compileSentiment(evidence, { end: evidence.end, items: labels });
    if (!attach) return sentiment;
    const issue = JSON.parse(read(rest[0]));
    check(issue?.windowStart === evidence.end + "T00:00:00.000Z"
      && issue.windowEnd === new Date(Date.parse(evidence.end) + 86_400_000).toISOString(),
      "The draft must cover the reviewed UTC day.");
    check(!Object.hasOwn(issue, "sentiment") || isDeepStrictEqual(issue.sentiment, sentiment),
      "The draft already contains a different sentiment snapshot.");
    // Corrections must be able to replace only the sentiment snapshot.
    if (!link) return { ...issue, sentiment };
    const topics = linkTopics(issue, sentiment, evidence, labels);
    if (!topics.length) return { ...issue, sentiment };
    return { ...issue, sentiment, discussionNotes: { followUps: [], ...issue.discussionNotes, topics } };
  }
  return { end: evidence.end, total: evidence.items.length, size, completed: batches.length - pending.length, batches: summary };
}

try {
  console.log(JSON.stringify(main(process.argv.slice(2)), null, 2));
} catch (error) {
  // Parsing errors and filesystem diagnostics can contain private content or paths.
  console.error(error instanceof BatchError ? error.message : "Cannot read or process private sentiment files.");
  process.exitCode = 1;
}
