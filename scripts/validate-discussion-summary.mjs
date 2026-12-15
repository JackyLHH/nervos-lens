import { readFile } from "node:fs/promises";
import { discussionSummaryHighlightLimit, isDiscussionSummaryCategory } from "../lib/discussion-summary-categories.ts";

const dayMs = 86_400_000;
const summaryFields = ["windowStart", "windowEnd", "generatedAt", "sources", "overview", "highlights", "featuredDiscussions"];
const highlightFields = ["category", "detail", "urls"];
const featuredFields = ["id", "source", "title", "url", "publishedAt", "updatedAt", "replyCount"];
const featuredLimit = 10;

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

function hasFields(value, fields) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}

function summaryText(value, limit) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= limit;
}

function summaryTime(value) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString() === value ? timestamp : NaN;
}

function originalUrl(value) {
  requireValid(typeof value === "string" && value.length <= 500, "Invalid source URL.");
  const url = new URL(value);
  requireValid(url.protocol === "https:" && !url.username && !url.password && !url.port, "Invalid source URL.");
  if (url.hostname === "talk.nervos.org") {
    requireValid(/^\/t\/(?:[^/]+\/)?[1-9]\d*(?:\/\d+)?\/?$/.test(url.pathname), "Expected a Nervos Talk topic link.");
  } else {
    requireValid(["x.com", "twitter.com", "www.x.com", "www.twitter.com"].includes(url.hostname)
      && /^\/[a-z0-9_]{1,15}\/status\/[1-9]\d*\/?$/i.test(url.pathname), "Expected an X post link.");
  }
  requireValid(!url.search && !url.hash, "Use the original link without tracking parameters.");
  return url.href;
}

function validateFeaturedDiscussions(discussions, start, end) {
  requireValid(Array.isArray(discussions) && discussions.length <= featuredLimit,
    `Expected up to ${featuredLimit} featured discussions.`);
  const ids = new Set();
  const urls = new Set();
  for (const discussion of discussions) {
    requireValid(hasFields(discussion, featuredFields), "Each featured discussion needs the seven public topic fields.");
    const { id, source, title, url, publishedAt, updatedAt, replyCount } = discussion;
    requireValid((source === "x" || source === "nervos-talk") && typeof url === "string" && url === url.trim()
      && summaryText(title, source === "x" ? 500 : 350),
      "Each featured discussion needs an X or Nervos Talk source, title, and original link.");
    const match = source === "x" ? /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/([1-9]\d{0,19})$/.exec(url)
      : /^https:\/\/talk\.nervos\.org\/t\/([1-9]\d{0,15})$/.exec(url);
    requireValid(match && id === `${source}:${match[1]}` && (source === "x" || Number.isSafeInteger(Number(match[1]))),
      "The featured discussion link must match its canonical source and ID.");
    const published = summaryTime(publishedAt);
    const updated = summaryTime(updatedAt);
    requireValid(published <= updated && updated >= start && updated < end,
      "Each featured discussion needs valid UTC times and activity within the summary window.");
    requireValid(replyCount === null || (Number.isSafeInteger(replyCount) && replyCount >= 0),
      "A featured discussion reply count must be a nonnegative integer or null.");
    requireValid(!ids.has(id) && !urls.has(url), "Featured discussion IDs and links must be unique.");
    ids.add(id);
    urls.add(url);
  }
}

function validateFeaturedEvidence(discussions, pool) {
  const byId = new Map();
  for (const item of pool) {
    requireValid(typeof item.id === "string" && !byId.has(item.id), "Expected unique topic IDs in the verified input.");
    byId.set(item.id, {
      ...item,
      updatedAt: item.latestActivityAt ?? item.publishedAt,
      replyCount: item.engagement?.replyCount ?? null,
    });
  }
  for (const discussion of discussions) {
    const verified = byId.get(discussion.id);
    requireValid(verified && featuredFields.every((field) => discussion[field] === verified[field]),
      "Each featured discussion must match a verified input topic exactly.");
  }
}

function validateSummary(summary, evidence) {
  requireValid(hasFields(summary, summaryFields), "Expected only the public discussion summary fields.");
  const start = summaryTime(summary.windowStart);
  const end = summaryTime(summary.windowEnd);
  const generated = summaryTime(summary.generatedAt);
  requireValid(start % dayMs === 0 && end - start === dayMs && generated >= end && generated <= Date.now() + 60_000,
    "The summary must cover one 08:00–08:00 Beijing window and have a valid generation time.");
  requireValid(Array.isArray(summary.sources) && summary.sources.length === 2
    && summary.sources.includes("x") && summary.sources.includes("nervos-talk"), "Expected X and Nervos Talk sources.");
  requireValid(summaryText(summary.overview, 800), "The English overview must be between 1 and 800 characters.");
  requireValid(Array.isArray(summary.highlights) && summary.highlights.length <= discussionSummaryHighlightLimit,
    `Expected up to ${discussionSummaryHighlightLimit} highlights.`);
  const cited = new Set();
  for (const highlight of summary.highlights) {
    requireValid(hasFields(highlight, highlightFields) && summaryText(highlight.detail, 500) && Array.isArray(highlight.urls)
      && highlight.urls.length >= 1 && highlight.urls.length <= 4,
      "Each highlight needs a category, detail, and one to four original links.");
    requireValid(isDiscussionSummaryCategory(highlight.category), "Expected an allowed discussion summary category.");
    highlight.urls.forEach((value) => cited.add(originalUrl(value)));
  }
  validateFeaturedDiscussions(summary.featuredDiscussions, start, end);
  if (evidence !== undefined) {
    requireValid(summary.windowStart === evidence?.window?.startInclusive && summary.windowEnd === evidence?.window?.endExclusive,
      "The summary window does not match the verified input.");
    requireValid(Array.isArray(evidence.sources) && evidence.sources.length === 2
      && evidence.sources.some((source) => source.source === "x")
      && evidence.sources.some((source) => source.source === "nervos-talk")
      && evidence.sources.every((source) => Array.isArray(source.evidence)), "The evidence does not contain both topic lists.");
    const pool = evidence.sources.flatMap((source) => source.evidence);
    const sources = new Set(pool.map(({ url }) => originalUrl(url)));
    requireValid([...cited].every((url) => sources.has(url)), "A cited link is absent from the verified input.");
    requireValid(summary.highlights.length > 0 || sources.size === 0, "Include a sourced highlight when collected material is available.");
    validateFeaturedEvidence(summary.featuredDiscussions, pool);
  }
  return {
    windowEnd: summary.windowEnd, highlights: summary.highlights.length, featuredDiscussions: summary.featuredDiscussions.length,
  };
}

try {
  const [summaryPath = "data/discussion-summary.json", evidencePath] = process.argv.slice(2);
  const summary = JSON.parse(await readFile(summaryPath, "utf8"));
  const evidence = evidencePath ? JSON.parse(await readFile(evidencePath, "utf8")) : undefined;
  console.log(JSON.stringify(validateSummary(summary, evidence)));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Unable to validate the discussion summary.");
  process.exitCode = 1;
}
