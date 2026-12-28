// Freeze a UTC calendar week from public material. Keep private Telegram identifiers out.
import assert from "node:assert/strict";
import { isCommunitySentiment } from "../lib/community-sentiment.ts";
import { readFile, writeFile } from "node:fs/promises";
import { telegramDailySummaries, telegramWindowParticipants } from "../data/telegram-daily-summaries.ts";
import { isDiscussionSummaryCategory } from "../lib/discussion-summary-categories.ts";

const read = async path => JSON.parse(await readFile(path, "utf8"));
const end = process.argv.slice(2).find(arg => !arg.startsWith("--"));
assert.match(end ?? "", /^\d{4}-\d\d-\d\d$/, "Supply the UTC Sunday of the issue");
const args = process.argv.slice(2);
const mode = args[1];
assert(args[0] === end && args.length <= 2 && [undefined, "--preflight", "--freeze-metrics", "--check", "--stamp"].includes(mode),
  "Use a Sunday date followed by one mode: --preflight, --freeze-metrics, --stamp or --check");
const { issues } = await read("data/discussion-summary.json");
assert.equal(new Date(end).getUTCDay(), 0, "Use a Sunday UTC cut-off");
const date = offset => new Date(Date.parse(end) + offset * 86400000).toISOString().slice(0, 10);
assert.equal(date(0), end);
// Use the dated file from the Mac, never a current live query with a historic label.
const pulseFile = "data/weekly/" + end + "-pulse.json";
const pulse = await read(pulseFile);
assert.equal(pulse.issueEnd, end);
assert.equal(pulse.period, "week");
assert.equal(pulse.source, "https://pulse.lusocryptolabs.com/digest?p=week&lang=en");
const since = Date.parse(date(1));
const cutoff = Date.parse(pulse.asOf);
assert(cutoff >= since && cutoff < since + 16 * 3600_000, "Pulse snapshot belongs to another week");
assert(Math.abs(cutoff - Date.parse(pulse.capturedAt)) <= 300_000);
assert(Array.isArray(pulse.news) && pulse.news.length <= 8);
assert.equal(new Set(pulse.news.map(row => row.name.toLowerCase())).size, pulse.news.length);
for (const row of pulse.news) {
  const created = Date.parse(row.createdAt);
  assert(created <= cutoff && created >= cutoff - 14 * 86_400_000, "Project outside the 14-day list");
}
for (const key of ["repos", "people"]) {
  const rows = pulse.rankings[key];
  assert(rows.length >= 1 && rows.length <= 5);
  assert.equal(new Set(rows.map(([id]) => id.toLowerCase())).size, rows.length);
}
const links = new Set();
const userCounts = [];
const days = Array.from({ length: 7 }, (_, i) => {
  const d = date(i - 6);
  const matches = issues.filter(row => row.windowStart === d + "T00:00:00.000Z");
  assert.equal(matches.length, 1, "Expected one briefing for " + d);
  const [{ windowEnd, highlights, dailyActivity, sentiment }] = matches;
  assert.equal(windowEnd, date(i - 5) + "T00:00:00.000Z");
  const [chat, duplicate] = telegramDailySummaries.filter(row => row.date === d);
  assert(chat && !duplicate, "Missing or duplicate Telegram summary for " + d);
  highlights.forEach(item => item.urls.forEach(link => links.add(link)));
  // A quiet day can have a verified sample but too few votes for a daily
  // percentage. Preserve null and use Sunday's independently weighted week.
  assert(isCommunitySentiment(sentiment, d), "Missing or invalid sentiment for " + d);
  assert(dailyActivity, "Missing discussion totals for " + d);
  assert(Number.isSafeInteger(chat.participantCount) && chat.participantCount > 0
    && chat.participantCount <= chat.messageCount, "Invalid Telegram counts for " + d);
  userCounts.push(chat.participantCount);
  const { x, topics, replies } = dailyActivity;
  assert([x, topics, replies, chat.messageCount].every(n => Number.isInteger(n) && n >= 0));
  return { date: d, archive: windowEnd.slice(0, 10), x, topics, replies, messages: chat.messageCount,
    mood: sentiment.today.mood, sample: sentiment.today.sample };
});
// The week has its own deduplication, weighting and cut-off. Daily snapshots
// can differ from a retrospective week even when all seven are present.
const snapshot = issues.find(row => row.windowStart.slice(0, 10) === end).sentiment;
const sentiment = snapshot.week;
assert(sentiment.start === date(-6) && sentiment.end === end && sentiment.days === 7 && sentiment.mood,
  "Missing seven-day sentiment ending " + end);
const output = "data/weekly/" + end + "-metrics.json";
// Counts must have been deduplicated across the exact week. When re-rendering
// after the window rolls, keep the matching snapshot instead of summing days.
let participants;
const saved = await read(output).catch(error => {
  if (error.code !== "ENOENT") throw error;
  return null;
});
if (telegramWindowParticipants.through === end) {
  assert.equal(telegramWindowParticipants.last7Days.matchedDays, 7, "Incomplete Telegram window ending " + end);
  participants = telegramWindowParticipants.last7Days.count;
} else {
  assert(saved, "No matching seven-day Telegram count for " + end + ". Recover the verified Sunday snapshot.");
  assert.equal(saved.sentiment.start, date(-6));
  assert.equal(saved.sentiment.end, end);
  assert.deepEqual(saved.days.map(d => [d.date, d.messages]), days.map(d => [d.date, d.messages]));
  participants = saved.participants;
}
assert(Number.isSafeInteger(participants) && participants >= Math.max(...userCounts)
  && participants <= userCounts.reduce((n, count) => n + count, 0), "Invalid weekly participant count for " + end);
const data = { days, participants, sentiment };
if (mode === "--preflight" || mode === "--freeze-metrics") {
  if (saved) assert.deepEqual(saved, data, "Frozen metrics differ. Check for corrections before continuing.");
  if (mode === "--freeze-metrics" && !saved) {
    await writeFile(output, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
  }
  console.log("Verified inputs for " + date(-6) + " to " + end + " UTC, Pulse as of " + pulse.asOf);
  process.exit(0);
}

const edition = await read("data/weekly/" + end + ".json");
assert.equal(edition.end, end);
assert.equal(edition.start, date(-6));
assert.equal(edition.number, 1 + (Date.parse(end) - Date.parse("2026-12-27")) / 604800000);
if (mode === "--stamp") edition.generatedAt = new Date().toISOString();
assert(Date.parse(edition.generatedAt) >= Date.parse(pulse.capturedAt), "Weekly edition predates its Pulse snapshot");
// Only include a dated event or a plan explicitly announced for the following UTC week.
const ahead = edition.weekAhead;
assert.equal(ahead.start, date(1));
assert.equal(ahead.end, date(7));
assert(Array.isArray(ahead.items));
let previous = 0;
for (const { scheduledFor } of ahead.items) {
  if (scheduledFor === null) {
    previous = Infinity; // Week-only plans follow all dated entries.
    continue;
  }
  assert.match(scheduledFor, /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:00Z)?$/);
  const timestamp = Date.parse(scheduledFor);
  assert(timestamp >= since && timestamp < Date.parse(date(8)), "Event outside The Week Ahead");
  assert.equal(new Date(timestamp).toISOString().slice(0, 10), scheduledFor.slice(0, 10));
  assert(timestamp >= previous, "List events chronologically, then week-only plans");
  previous = timestamp;
}
for (const item of [edition.lead, ...edition.highlights, ...ahead.items]) {
  assert(item.detail.length && item.urls.length);
  if (item.sourceLabels) assert.equal(item.sourceLabels.length, item.urls.length);
  assert(!item.category || isDiscussionSummaryCategory(item.category));
  for (const url of item.urls) assert(links.has(url), "Source outside this week: " + url);
}
if (mode === "--check" || saved) assert.deepEqual(saved, data);
else await writeFile(output, JSON.stringify(data, null, 2) + "\n", { flag: "wx" });
if (mode === "--stamp") {
  await writeFile("data/weekly/" + end + ".json", JSON.stringify(edition, null, 2) + "\n");
}
console.log("Verified 7 consecutive UTC days, The Week Ahead, all editorial links and matched weekly aggregates.");
