// Freeze a UTC calendar week from public material. Keep private Telegram identifiers out.
import assert from "node:assert/strict";
import { isCommunitySentiment } from "../lib/community-sentiment.ts";
import { readFile, writeFile } from "node:fs/promises";
import { telegramDailySummaries, telegramWindowParticipants } from "../data/telegram-daily-summaries.ts";
import { isDiscussionSummaryCategory } from "../lib/discussion-summary-categories.ts";

const read = async path => JSON.parse(await readFile(path, "utf8"));
const end = process.argv.slice(2).find(arg => !arg.startsWith("--"));
assert.match(end ?? "", /^\d{4}-\d\d-\d\d$/, "Supply the UTC Sunday of the issue");
const edition = await read("data/weekly/" + end + ".json");
const { issues } = await read("data/discussion-summary.json");
assert.equal(new Date(end).getUTCDay(), 0, "Use a Sunday UTC cut-off");
assert.equal(edition.end, end);
const date = offset => new Date(Date.parse(end) + offset * 86400000).toISOString().slice(0, 10);
assert.equal(edition.start, date(-6));
assert.equal(edition.number, 1 + (Date.parse(end) - Date.parse("2026-12-27")) / 604800000);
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
if (process.argv.includes("--stamp")) edition.generatedAt = new Date().toISOString();
assert(Date.parse(edition.generatedAt) >= Date.parse(pulse.capturedAt), "Weekly edition predates its Pulse snapshot");
const links = new Set();
const days = Array.from({ length: 7 }, (_, i) => {
  const d = date(i - 6);
  const matches = issues.filter(row => row.windowStart === d + "T00:00:00.000Z");
  assert.equal(matches.length, 1, "Expected one briefing for " + d);
  const [{ windowEnd, highlights, dailyActivity, sentiment }] = matches;
  assert.equal(windowEnd, date(i - 5) + "T00:00:00.000Z");
  const [chat, duplicate] = telegramDailySummaries.filter(row => row.date === d);
  assert(chat && !duplicate, "Missing or duplicate Telegram summary for " + d);
  highlights.forEach(item => item.urls.forEach(link => links.add(link)));
  assert.equal(sentiment.today.end, d);
  assert(sentiment.today.mood);
  const { x, topics, replies } = dailyActivity;
  assert([x, topics, replies, chat.messageCount].every(n => Number.isInteger(n) && n >= 0));
  return { date: d, archive: windowEnd.slice(0, 10), x, topics, replies, messages: chat.messageCount,
    mood: sentiment.today.mood, sample: sentiment.today.sample };
});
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
// The week has its own deduplication, weighting and cut-off. Daily snapshots
// can differ from a retrospective week even when all seven are present.
const snapshot = issues.find(row => row.windowStart.slice(0, 10) === end).sentiment;
assert(isCommunitySentiment(snapshot, end));
const sentiment = snapshot.week;
assert(sentiment.start === edition.start && sentiment.end === end && sentiment.days === 7 && sentiment.mood);
const output = "data/weekly/" + end + "-metrics.json";
// Counts must have been deduplicated across the exact week. When re-rendering
// after the window rolls, keep the matching snapshot instead of summing days.
let participants;
if (telegramWindowParticipants.through === end && telegramWindowParticipants.last7Days.matchedDays === 7) {
  participants = telegramWindowParticipants.last7Days.count;
} else {
  const saved = await read(output);
  assert(saved.sentiment.start === edition.start && saved.sentiment.end === end);
  assert.deepEqual(saved.days.map(d => d.messages), days.map(d => d.messages));
  participants = saved.participants;
}
assert(Number.isInteger(participants) && participants > 0);
const data = { days, participants, sentiment };
if (process.argv.includes("--check")) assert.deepEqual(await read(output), data);
else await writeFile(output, JSON.stringify(data, null, 2) + "\n");
if (process.argv.includes("--stamp")) {
  await writeFile("data/weekly/" + end + ".json", JSON.stringify(edition, null, 2) + "\n");
}
console.log("Verified 7 consecutive UTC days, The Week Ahead, all editorial links and matched weekly aggregates.");
