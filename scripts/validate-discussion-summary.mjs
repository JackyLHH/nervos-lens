import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { isCommunitySentiment } from "../lib/community-sentiment.ts";
import { fetchDeveloperActivity, isEditionActivity } from "../lib/developer-activity.ts";
import { isDiscussionNotes, telegramRef } from "../lib/discussion-notes.ts";
import { telegramDailySummaries } from "../data/telegram-daily-summaries.ts";
import { isEditionCover } from "../lib/edition-artwork.ts";
import {
  discussionSummaryArchiveDays, discussionSummaryHighlightLimit, isDiscussionSummaryCategory,
} from "../lib/discussion-summary-categories.ts";
import { isDailyActivity, readDiscussionSummarySources, redditDiscussionUrl } from "../lib/discussion-summary-sources.ts";

const dayMs = 86_400_000;
const retentionMs = discussionSummaryArchiveDays * dayMs;
const summaryFields = ["windowStart", "windowEnd", "generatedAt", "sources", "highlights", "featuredDiscussions"];
const optionalSummaryFields = ["overview", "cover", "sentiment", "discussionNotes", "dailyActivity", "developerActivity"];
const highlightFields = ["category", "detail", "urls"];
const featuredFields = ["id", "source", "title", "url", "publishedAt", "updatedAt", "replyCount"];
const optionalFeaturedFields = ["viewCount", "likeCount"];
const featuredMetricFields = ["replyCount", ...optionalFeaturedFields];
const featuredLimit = 10;

function requireValid(condition, message) {
  if (!condition) throw new Error(message);
}

function hasFields(value, fields, optionalFields = []) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && fields.every((field) => Object.hasOwn(value, field))
    && Object.keys(value).every((field) => fields.includes(field) || optionalFields.includes(field));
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
  } else if (url.hostname === "www.reddit.com") {
    requireValid(redditDiscussionUrl.test(value), "Expected a canonical Reddit topic link.");
  } else {
    requireValid(["x.com", "twitter.com", "www.x.com", "www.twitter.com"].includes(url.hostname)
      && /^\/[a-z0-9_]{1,15}\/status\/[1-9]\d*\/?$/i.test(url.pathname), "Expected an X post link.");
  }
  requireValid(!url.search && !url.hash, "Use the original link without tracking parameters.");
  return url.href;
}

function validateFeaturedDiscussions(discussions, sources, start, end) {
  requireValid(Array.isArray(discussions) && discussions.length <= featuredLimit,
    `Expected up to ${featuredLimit} featured discussions.`);
  const ids = new Set();
  const urls = new Set();
  for (const discussion of discussions) {
    requireValid(hasFields(discussion, featuredFields, optionalFeaturedFields),
      "Each featured discussion needs the public topic fields and may include views and likes.");
    const { id, source, title, url, publishedAt, updatedAt } = discussion;
    requireValid(sources.includes(source) && typeof url === "string" && url === url.trim()
      && summaryText(title, source === "x" ? 500 : 350),
      "Each featured discussion needs an included source, title, and original link.");
    const match = source === "x" ? /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/([1-9]\d{0,19})$/.exec(url)
      : source === "reddit" ? redditDiscussionUrl.exec(url) : /^https:\/\/talk\.nervos\.org\/t\/([1-9]\d{0,15})$/.exec(url);
    requireValid(match && id === `${source}:${match.groups?.id ?? match[1]}`
      && (source !== "nervos-talk" || Number.isSafeInteger(Number(match[1]))),
      "The featured discussion link must match its canonical source and ID.");
    const published = summaryTime(publishedAt);
    const updated = summaryTime(updatedAt);
    requireValid(published <= updated && updated >= start && updated < end && (source !== "reddit" || published === updated),
      "Each featured discussion needs valid UTC times and activity within the summary window.");
    for (const field of featuredMetricFields) {
      if (!Object.hasOwn(discussion, field)) continue;
      const value = discussion[field];
      requireValid(value === null || (Number.isSafeInteger(value) && value >= 0),
        "Featured discussion engagement counts must be nonnegative integers or null.");
    }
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
      viewCount: item.engagement?.viewCount ?? null,
      likeCount: item.engagement?.likeCount ?? null,
    });
  }
  for (const discussion of discussions) {
    const verified = byId.get(discussion.id);
    requireValid(verified && Object.keys(discussion).every((field) => discussion[field] === verified[field]),
      "Each featured discussion must match a verified input topic exactly.");
    requireValid(discussion.source !== "reddit" || verified.publishedAtPrecision === "time" && verified.publishedAtEstimated === false,
      "Featured Reddit posts must have a verified publication time.");
  }
}

function activityFromEvidence(evidence) {
  const source = id => evidence.sources.find(row => row.source === id);
  const x = source("x"), talk = source("nervos-talk"), reddit = source("reddit");
  // Legacy evidence contains only a curated sample. It cannot establish daily totals.
  if (x.publishedInWindow === undefined || talk.repliesInWindow === undefined) return;
  const result = {
    x: x.publishedInWindow, topics: talk.publishedInWindow, replies: talk.repliesInWindow,
    repliesPartial: talk.replyCoverage !== "complete",
    reddit: reddit ? reddit.publishedInWindow : null,
    redditPartial: !!reddit && evidence.reddit?.status !== "included",
    redditEstimated: reddit?.estimatedDates ?? !!reddit?.evidence.some(item => item.publishedAtEstimated),
  };
  requireValid(isDailyActivity(result), "Invalid daily activity in the verified input.");
  return result;
}

function validateSummary(summary, evidence, checkTelegram = false) {
  requireValid(hasFields(summary, summaryFields, optionalSummaryFields), "Expected only the public discussion summary fields.");
  const start = summaryTime(summary.windowStart);
  const end = summaryTime(summary.windowEnd);
  const generated = summaryTime(summary.generatedAt);
  requireValid(start % dayMs === 0 && end - start === dayMs && generated >= end && generated <= Date.now() + 60_000,
    "The summary must cover one complete UTC calendar day and have a valid generation time.");
  if (Object.hasOwn(summary, "sentiment")) requireValid(isCommunitySentiment(summary.sentiment, new Date(start).toISOString().slice(0, 10)),
    "Community Sentiment requires public aggregates aligned to this issue.");
  const summarySources = readDiscussionSummarySources(summary.sources);
  requireValid(summarySources, "Expected X and Nervos Talk sources, with Reddit when available.");
  if (Object.hasOwn(summary, "dailyActivity")) {
    requireValid(isDailyActivity(summary.dailyActivity)
      && (summary.dailyActivity.reddit !== null) === summarySources.includes("reddit"), "Invalid public daily activity.");
  }
  if (Object.hasOwn(summary, "developerActivity")) {
    requireValid(summary.developerActivity === null || isEditionActivity(summary.developerActivity, end),
      "Invalid Developer Activity. Expected the public daily CKB Pulse board from the UTC publication date.");
  }
  if (Object.hasOwn(summary, "overview")) {
    requireValid(summaryText(summary.overview, 800), "A legacy overview must be between 1 and 800 characters.");
  }
  requireValid(Array.isArray(summary.highlights) && summary.highlights.length <= discussionSummaryHighlightLimit,
    `Expected up to ${discussionSummaryHighlightLimit} highlights.`);
  if (Object.hasOwn(summary, "cover")) {
    requireValid(summary.highlights.length && isEditionCover(summary.cover),
      "A cover needs a lead story, a headline (1–100 characters) and illustration alt text (1–240 characters).");
  }
  const cited = new Set();
  for (const highlight of summary.highlights) {
    requireValid(hasFields(highlight, highlightFields) && summaryText(highlight.detail, 500) && Array.isArray(highlight.urls)
      && highlight.urls.length >= 1 && highlight.urls.length <= 4,
      "Each highlight needs a category, detail, and one to four original links.");
    requireValid(isDiscussionSummaryCategory(highlight.category), "Expected an allowed discussion summary category.");
    for (const value of highlight.urls) {
      const url = originalUrl(value);
      requireValid(!redditDiscussionUrl.test(url) || summarySources.includes("reddit"), "A Reddit link requires Reddit as a source.");
      cited.add(url);
    }
  }
  if (Object.hasOwn(summary, "discussionNotes")) {
    const day = new Date(start).toISOString().slice(0, 10);
    const allowed = checkTelegram
      ? new Set(telegramDailySummaries.find(item => item.date === day)?.paragraphs.map(telegramRef) ?? [])
      : undefined;
    requireValid(isDiscussionNotes(summary.discussionNotes, cited, allowed),
      "Check discussion notes, follow-up IDs and references to this day's highlights or public Telegram paragraphs.");
  }
  validateFeaturedDiscussions(summary.featuredDiscussions, summarySources, start, end);
  if (evidence !== undefined) {
    requireValid(summary.windowStart === evidence?.window?.startInclusive && summary.windowEnd === evidence?.window?.endExclusive,
      "The summary window does not match the verified input.");
    requireValid(Array.isArray(evidence.sources) && evidence.sources.every((source) => Array.isArray(source?.evidence))
      && isDeepStrictEqual(summarySources, readDiscussionSummarySources(evidence.sources.map(({ source }) => source))),
      "The published source list must match the verified topic lists.");
    if (summary.dailyActivity) requireValid(isDeepStrictEqual(summary.dailyActivity, activityFromEvidence(evidence)),
      "Daily activity must match the full verified input.");
    const pool = evidence.sources.flatMap((source) => source.evidence);
    for (const item of pool) {
      if (item.kind !== "reply") continue;
      const created = summaryTime(item.publishedAt);
      requireValid(item.source === "nervos-talk" && /^nervos-talk:post:[1-9]\d*$/.test(item.id)
        && Number.isSafeInteger(item.topicId) && item.topicId > 0 && Number.isSafeInteger(item.postNumber) && item.postNumber > 1
        && item.url === `https://talk.nervos.org/t/${item.topicId}/${item.postNumber}`
        && created >= start && created < end,
        "A Nervos Talk reply needs its own permalink and creation time inside the UTC reporting window.");
    }
    const sources = new Set(pool.map(({ url }) => originalUrl(url)));
    if (Object.hasOwn(evidence, "leadUrl")) {
      const lead = pool.find(item => item.url === evidence.leadUrl);
      const activity = summaryTime(lead?.kind === "thread-activity" ? lead.latestActivityAt : lead?.publishedAt);
      requireValid(activity >= start && activity < end, "The requested Top Story needs verified evidence inside this UTC reporting window.");
      requireValid(summary.highlights[0]?.urls[0] === evidence.leadUrl, "The first highlight must cite the requested Top Story first.");
    }
    requireValid([...cited].every((url) => sources.has(url)), "A cited link is absent from the verified input.");
    requireValid(summary.highlights.length > 0 || sources.size === 0, "Include a sourced highlight when collected material is available.");
    validateFeaturedEvidence(summary.featuredDiscussions, pool);
  }
  return {
    windowEnd: summary.windowEnd, highlights: summary.highlights.length, featuredDiscussions: summary.featuredDiscussions.length,
  };
}

function validateArchive(archive, evidence, checkNewest = false) {
  requireValid(hasFields(archive, ["issues"]) && Array.isArray(archive.issues)
    && archive.issues.length <= discussionSummaryArchiveDays,
    `Expected a discussion summary archive with up to ${discussionSummaryArchiveDays} daily issues.`);
  let previous = Infinity;
  let cutoff = -Infinity;
  let newest;
  for (const [index, issue] of archive.issues.entries()) {
    const issueResult = validateSummary(issue, index === 0 ? evidence : undefined, index === 0 && checkNewest);
    const end = summaryTime(issueResult.windowEnd);
    if (index === 0) {
      newest = issueResult;
      cutoff = end - retentionMs;
    }
    requireValid(end < previous, "Archive issues must be ordered newest first with one issue per UTC date.");
    requireValid(end > cutoff, "An archive issue exceeds the retention window.");
    previous = end;
  }
  requireValid(newest || evidence === undefined, "An archive needs a newest issue to match verified input.");
  return { ...(newest ?? { windowEnd: null, highlights: 0, featuredDiscussions: 0 }), issues: archive.issues.length };
}

function archiveWithIssue(base, issue, evidence) {
  validateArchive(base);
  const latest = base.issues[0];
  // A Telegram correction must not block an unrelated sentiment-only repair.
  const checkTelegram = latest?.windowStart !== issue?.windowStart
    || !isDeepStrictEqual(latest?.discussionNotes, issue?.discussionNotes);
  const { windowEnd } = validateSummary(issue, evidence, checkTelegram);
  const end = summaryTime(windowEnd);
  requireValid(!issue.highlights.length || issue.cover || (latest?.windowEnd === windowEnd && !latest.cover),
    "Provide a cover for the first highlight of each new issue.");
  // Check publication completeness here so unchanged history can still be read and pruned.
  if (latest?.windowEnd === windowEnd && latest.sentiment) {
    requireValid(issue.sentiment, "A correction cannot remove existing Community Sentiment.");
  }
  requireValid(!issue.highlights.length || issue.sentiment,
    "Provide Community Sentiment for every new or corrected news edition.");
  if (issue.sentiment) {
    requireValid(!issue.highlights.length || issue.sentiment.today.sample > 0,
      "A news edition needs discussion evidence from its reporting day.");
    for (const panel of [issue.sentiment.today, issue.sentiment.week]) {
      requireValid(!panel.sample || panel.topics.length,
        "Community Sentiment requires Hot Topics for each nonempty Today and Past 7 days sample.");
    }
  }
  requireValid(end > utcToday() - retentionMs, "A new or corrected issue must be within the current retention window.");
  requireValid(!latest || end >= summaryTime(latest.windowEnd), "A new or corrected issue must be for the newest UTC date.");
  const retained = retainedIssues(base.issues, end).filter((row) => row.windowEnd !== windowEnd);
  const totals = evidence && activityFromEvidence(evidence);
  const previous = latest?.windowEnd === windowEnd && latest.dailyActivity;
  const dailyActivity = totals ?? issue.dailyActivity ?? previous;
  const published = dailyActivity ? { ...issue, dailyActivity } : issue;
  requireValid(!dailyActivity || (dailyActivity.reddit !== null) === published.sources.includes("reddit"),
    "Changing the source list requires updated activity evidence.");
  const frozen = latest?.windowEnd === windowEnd && latest.developerActivity;
  if (frozen) {
    requireValid(!Object.hasOwn(issue, "developerActivity") || isDeepStrictEqual(issue.developerActivity, frozen),
      "A correction cannot remove or replace published Developer Activity.");
    return { issues: [{ ...published, developerActivity: frozen }, ...retained] };
  }
  return { issues: [published, ...retained] };
}

// Only --append contacts Pulse. Retries and CI can reuse a saved draft, and
// corrections keep the published rankings even when the live board has moved.
export async function appendIssue(base, issue, evidence, { fetchActivity = fetchDeveloperActivity, wait = delay, warn = console.warn } = {}) {
  const archive = archiveWithIssue(base, issue, evidence);
  const current = archive.issues[0];
  if (current.developerActivity) return archive;
  const end = summaryTime(current.windowEnd);
  let reason = "the UTC publication date has passed";
  if (end === utcToday()) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await wait(1000 * attempt);
      try {
        const { asOf, day, news } = await fetchActivity();
        const board = { asOf, day, news };
        if (isEditionActivity(board, end)) {
          archive.issues[0] = { ...current, developerActivity: board };
          return archive;
        }
        reason = "no valid board for the UTC publication date";
      } catch {
        reason = "CKB Pulse could not be reached or verified";
      }
    }
  }
  warn("WARNING: Developer Activity unavailable for " + current.windowStart.slice(0, 10) + " (" + reason
    + "). Saving an explicit gap. Retry with the original dated board at review.");
  archive.issues[0] = { ...current, developerActivity: null };
  return archive;
}

function retainedIssues(issues, referenceDay) {
  return issues.filter((issue) => summaryTime(issue.windowEnd) > referenceDay - retentionMs);
}

function utcToday() {
  return Math.floor(Date.now() / dayMs) * dayMs;
}

function pruneArchive(archive) {
  validateArchive(archive);
  return { issues: retainedIssues(archive.issues, utcToday()) };
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function main(args) {
  if (args[0] === "--help") {
    console.log("Usage: node scripts/validate-discussion-summary.mjs [<archive> [<evidence>]]\n"
      + "       node scripts/validate-discussion-summary.mjs --append <archive> <new-issue> <evidence>\n"
      + "       node scripts/validate-discussion-summary.mjs --prune <archive>\n"
      + "       node scripts/validate-discussion-summary.mjs --compare-base <base-archive> <candidate-archive> [<evidence>]\n"
      + "Append and prune print the validated archive. Save it to a new file, then replace the archive after a successful run.");
    return;
  }
  if (args[0] === "--append") {
    requireValid(args.length === 4, "Append requires the current archive, a new issue, and its verified input.");
    const [base, issue, evidence] = await Promise.all(args.slice(1).map(readJson));
    const archive = await appendIssue(base, issue, evidence);
    console.log(JSON.stringify(archive, null, 2));
    return;
  }
  if (args[0] === "--prune") {
    requireValid(args.length === 2, "Prune requires the current archive.");
    console.log(JSON.stringify(pruneArchive(await readJson(args[1])), null, 2));
    return;
  }
  if (args[0] === "--compare-base") {
    requireValid(args.length === 3 || args.length === 4, "Comparison requires the base and candidate archives and optional verified input.");
    const [base, candidate, evidence] = await Promise.all(args.slice(1).map(readJson));
    const result = validateArchive(candidate, evidence);
    const pruned = pruneArchive(base);
    requireValid(!isDeepStrictEqual(candidate, base), "The candidate archive must add, revise, or expire an issue.");
    if (!isDeepStrictEqual(candidate, pruned)) {
      requireValid(candidate.issues.length > 0, "An empty candidate archive requires every issue to have expired.");
      const expected = archiveWithIssue(base, candidate.issues[0]);
      requireValid(Object.hasOwn(candidate.issues[0], "developerActivity"),
        "Run --append to save Developer Activity or an explicit CKB Pulse coverage gap.");
      requireValid(isDeepStrictEqual(candidate, expected), "A publish may revise only the newest issue and remove expired issues.");
    }
    console.log(JSON.stringify(result));
    return;
  }
  requireValid(args.length <= 2 && !args[0]?.startsWith("--"), "Expected an archive path and optional verified input.");
  const [archivePath = "data/discussion-summary.json", evidencePath] = args;
  const [archive, evidence] = await Promise.all([readJson(archivePath), evidencePath ? readJson(evidencePath) : undefined]);
  console.log(JSON.stringify(validateArchive(archive, evidence, evidence !== undefined)));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Unable to validate the discussion summary.");
    process.exitCode = 1;
  }
}
