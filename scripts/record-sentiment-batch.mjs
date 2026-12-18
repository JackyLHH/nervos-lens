// Expand one reviewer's ordered choices. Never infer a label from discussion text.
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { compileSentiment } from "./compile-sentiment.mjs";
import { writePrivate } from "./prepare-sentiment.mjs";

class ReviewError extends Error {}
function check(ok, message) {
  if (!ok) throw new ReviewError(message);
}

async function read(path) {
  check((await lstat(path)).isFile(), "Expected regular JSON files.");
  return JSON.parse(await readFile(path, "utf8"));
}

// topics.json maps a code to [public label, target]. The first code sets the target.
function validateTopics(table) {
  check(table && typeof table === "object" && !Array.isArray(table), "Invalid topics.json.");
  for (const [code, pair] of Object.entries(table)) {
    check(/^[A-Z]+$/.test(code) && Array.isArray(pair) && pair.length === 2
      && typeof pair[0] === "string" && pair[0].trim() && pair[0].trim() === pair[0] && pair[0].length <= 64
      && !/[<>@\p{Cc}\p{Cf}]|:\/\/|\b(?:www\.|t\.me\/)|\d{10}/iu.test(pair[0])
      && ["market", "ecosystem", "other"].includes(pair[1]), "Invalid topic code, public label or target.");
  }
}

const tones = { "+": ["positive", "optimism"], "-": ["negative", "concern"],
  "0": ["neutral", "neutral"], "?": [null, "mixed"] };

function expand(row, token, table, position) {
  const { id, source, context } = row;
  if (token === "x") return { id, skip: true };
  if (token === "g") {
    check(source === "x" && row.xAnalysis, "Grok label unavailable at position " + position);
    return { id, useGrok: true };
  }
  const match = /^([A-Z]+(?:,[A-Z]+){0,2})([+0?-])([*!~]{0,2})(?::([a-z0-9_-]{1,64}))?$/.exec(token);
  check(match, "Invalid choice at position " + position);
  const [, names, tone, flags, duplicateGroup] = match;
  const codes = names.split(",");
  check(codes.every(code => Object.hasOwn(table, code))
    && new Set(codes.map(code => table[code][0].toLowerCase())).size === codes.length
    && new Set(flags).size === flags.length && !(flags.includes("!") && flags.includes("~")),
  "Unknown or repeated topic or conflicting flags at position " + position);
  const headline = (source === "nervos-talk" || source === "reddit")
    && !(typeof context === "string" && context.trim());
  check(!headline || tone === "?", "Use ? or x for the headline at position " + position);
  const [sentiment, emotion] = tones[tone];
  return {
    id, topics: codes.map(code => table[code][0]), sentiment, emotion, sentimentTarget: table[codes[0]][1],
    isPromotion: flags.includes("*"), confidence: flags.includes("!") ? 1 : flags.includes("~") ? 0.62 : 0.85,
    ...(duplicateGroup ? { duplicateGroup } : {}),
  };
}

async function main([dir, number, choices, ...extra]) {
  check(dir && /^\d+$/.test(number) && Number.isSafeInteger(Number(number)) && Number(number) > 0
    && choices?.trim() && !extra.length, "Usage: node scripts/record-sentiment-batch.mjs PRIVATE_DIR NUMBER 'CHOICES'");
  const n = String(Number(number)).padStart(3, "0");
  const folder = await lstat(dir);
  check(folder.isDirectory() && !(folder.mode & 0o077), "Use a private batch directory.");
  const { end, items } = await read(join(dir, n + ".input.json"));
  const table = await read(join(dir, "topics.json"));
  validateTopics(table);
  const tokens = choices.trim().split(/\s+/);
  check(Array.isArray(items) && items.length === tokens.length, "Expected exactly one choice per input row.");
  const ids = new Set();
  for (const row of items) {
    check((typeof row?.id === "string" && row.id.trim() || Number.isSafeInteger(row?.id))
      && !ids.has(String(row.id)), "Missing or repeated input ID.");
    ids.add(String(row.id));
  }
  const decisions = { end, items: items.map((row, i) => expand(row, tokens[i], table, i + 1)) };
  // Reuse the publisher's checks, including validity of any supplied Grok labels.
  compileSentiment({ end, items, gaps: [] }, decisions);
  const name = n + ".decisions.json";
  await writePrivate(join(dir, name), decisions);
  console.log(name, decisions.items.length);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  // JSON parsing and filesystem errors may include private text and paths.
  console.error(error instanceof ReviewError ? error.message : error.code === "EEXIST"
    ? "Decisions already exist. No changes made." : "Check the private review directory, input and labels.");
  process.exitCode = 1;
}
