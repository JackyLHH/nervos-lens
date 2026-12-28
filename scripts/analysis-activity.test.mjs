import assert from "node:assert/strict";
import test from "node:test";
import { activityDays, dailyChange, forumFollowUps } from "../lib/analysis-activity.ts";

const end = "2026-12-18";
const opening = { source: "nervos-talk", id: "t:2", publishedAt: "2026-12-17T23:59:59Z", replyCount: 500 };
const reply = { id: 13, url: "https://talk.nervos.org/t/2/13", postNumber: 13, isTopicAuthor: true,
  publishedAt: "2026-12-18T00:00:00Z", summary: "Week one progress update" };
const day = (date, messageCount, participantCount) => ({ date, messageCount, participantCount });
const post = (source, id, publishedAt) => ({ source, id, publishedAt });

test("UTC activity includes posts and real replies once, independent of the thread's total count", () => {
  const items = [
    { ...opening, talkReplies: [reply, reply, { ...reply, postNumber: 1, id: 14 }] },
    { ...opening, talkReplies: [reply] },
    { ...opening, id: "older", publishedAt: "2022-01-01", talkReplies: [
      { ...reply, id: 15, publishedAt: "2026-12-18T10:30:00-03:30" },
      { ...reply, id: 16, publishedAt: "2026-12-19T00:00:00Z" },
    ] },
    post("x", 1, "2026-12-19T01:00:00+03:00"), post("x", 1, end),
    post("reddit", 1, end), post("telegram", 1, end), post("x", 2, "not-a-date"),
    post("x", 3, "2026-12-12T00:00:00Z"), post("x", 4, "2026-12-11T23:59:59Z"),
  ];
  const rows = activityDays(items, [day(end, 63, 16)], end, 7);
  assert.equal(rows.length, 7);
  assert.equal(rows[0].date, "2026-12-12");
  assert.equal(rows[0].counts.x, 1);
  assert.equal(rows.at(-2).topics, 1);
  assert.equal(rows.at(-2).counts["nervos-talk"], 1);
  assert.equal(rows.at(-1).topics, 0);
  assert.equal(rows.at(-1).replies, 2);
  assert.equal(rows.at(-1).participants, 16);
  assert.deepEqual(rows.at(-1).counts, { x: 1, reddit: 1, "nervos-talk": 2, telegram: 63 });
});

test("explicit Telegram zero differs from missing coverage and participants are daily only", () => {
  const rows = activityDays([], [day(end, 0, 0), day("2026-12-16", 41, 24)], end, 30);
  assert.equal(rows.length, 30);
  assert.equal(rows[0].date, "2026-11-19");
  assert.equal(rows.at(-1).counts.telegram, 0);
  assert.equal(rows.at(-1).participants, 0);
  assert.equal(rows.at(-2).participants, null);
  assert.ok(Object.values(rows.at(-2).counts).every(n => n === null));
  assert.equal(rows.at(-3).participants, 24);
});

test("do not fabricate a growth rate across gaps, zero bases, estimated Reddit dates or Telegram changes", () => {
  const [a, b, c, d] = activityDays([
    post("reddit", 1, "2026-12-17"), { ...post("reddit", 2, end), publishedAtEstimated: true },
  ], [day("2026-12-15", 0, 0), day("2026-12-16", 4, 2), day("2026-12-17", 7, 2), day(end, 5, 3)], end, 7).slice(-4);
  assert.equal(dailyChange(b, a, "telegram", end, []), null);
  assert.equal(dailyChange(c, b, "telegram", end, []), .75);
  assert.equal(dailyChange(c, b, "telegram", end, [b.date]), null);
  assert.equal(dailyChange(c, b, "telegram", end, [c.date]), null);
  assert.equal(dailyChange(c, a, "telegram", end, []), null);
  assert.equal(dailyChange(d, c, "telegram", end, []), null);
  assert.equal(dailyChange(d, c, "reddit", end, []), null);
  assert.equal(dailyChange(d, c, "x", end, []), null);
});

test("an older topic means earlier than its reply's own UTC day, including within the selected week", () => {
  const sameDay = { ...reply, id: 11, publishedAt: "2026-12-17T23:59:59.999Z" };
  const later = { ...reply, id: 14, url: "https://talk.nervos.org/t/2/14",
    publishedAt: "2026-12-18T09:00:00Z", isTopicAuthor: false, summary: "When will voting start?" };
  const topics = [{ ...opening, talkReplies: [sameDay, reply, later, reply] }];
  const result = forumFollowUps(topics, end, 7, [
    { windowStart: end, highlights: [{ urls: [reply.url, "https://talk.nervos.org/t/2"] }] },
    { windowStart: "2026-12-19", highlights: [{ urls: [later.url] }] },
  ]);
  assert.deepEqual(result.map(r => [r.reply.id, r.kind, r.picked, r.reply.isTopicAuthor]), [
    [14, "Question", false, false], [13, "Update", true, true],
  ]);
  assert.equal(forumFollowUps(topics, "2026-12-17", 7).length, 0);
  assert.equal(forumFollowUps(topics, "2026-12-25", 7).length, 0);
});

test("an edited title and missing excerpt never classify an ordinary reply as progress", () => {
  const [item] = forumFollowUps([{ ...opening, title: "Progress update", talkReplies: [{ ...reply, summary: null }] }], end, 30);
  assert.equal(item.kind, "Reply");
  assert.equal(item.picked, false);
});

test("60 UTC days retain verified totals after raw posts expire, with no fabricated missing days", () => {
  const saved = { x: 11, topics: 2, replies: 8, repliesPartial: false, reddit: 1, redditPartial: false, redditEstimated: true };
  const issues = ["2026-10-19", "2026-10-20", end].map(windowStart => ({ windowStart, dailyActivity: saved }));
  const rows = activityDays([post("x", 9, "2026-10-20")], [day(end, 63, 16)], end, 60, issues);
  assert.equal(rows.length, 60);
  assert.equal(rows[0].date, "2026-10-20");
  assert.deepEqual(rows[0].counts, { x: 11, "nervos-talk": 10, reddit: 1, telegram: null });
  assert.equal(rows[1].counts.x, null);
  assert.equal(rows.at(-1).participants, 16);
  assert.equal(rows.at(-1).estimated, true);
});

test("partial reply coverage cannot imply zero activity or a daily percentage", () => {
  const dailyActivity = { x: 0, topics: 0, replies: 0, repliesPartial: true, reddit: null, redditPartial: false, redditEstimated: false };
  const rows = activityDays([opening], [], end, 60, [{ windowStart: end, dailyActivity }]);
  assert.equal(rows.at(-1).counts["nervos-talk"], null);
  assert.equal(rows.at(-1).counts.x, 0);
  assert.equal(rows.at(-1).counts.reddit, null);
  assert.equal(dailyChange(rows.at(-1), rows.at(-2), "nervos-talk", "", []), null);
});

test("older reply details outside the website edition gallery still belong to the 60-day analysis", () => {
  const first = { ...reply, id: 11, publishedAt: "2026-10-20T00:00:00Z" };
  const expired = { ...reply, id: 12, publishedAt: "2026-10-19T23:59:59Z" };
  const items = [{ ...opening, publishedAt: "2025-01-01", talkReplies: [expired, first, reply] }];
  const results = forumFollowUps(items, end, 60);
  assert.deepEqual(results.map(r => r.reply.id), [13, 11]);
  assert.equal(activityDays(items, [], end, 60)[0].replies, 1);
});

test("a searched day can show zero without turning a coverage gap into a daily decline", () => {
  const saved = { x: 1, topics: 0, replies: 0, repliesPartial: false, reddit: null, redditPartial: false, redditEstimated: false };
  const issues = [{ windowStart: end, dailyActivity: saved }];
  const items = [post("reddit", 1, "2026-12-17")];
  const counts = (dates, posts = items) => activityDays(posts, [], end, 60, issues, false, dates);
  const rows = counts([end, "2026-10-20"]);
  assert.equal(rows.at(-1).counts.reddit, 0);
  assert.equal(rows.at(-2).counts.reddit, 1);
  assert.equal(rows.at(-3).counts.reddit, null);
  assert.equal(rows[0].counts.reddit, null);
  assert.equal(dailyChange(rows.at(-1), rows.at(-2), "reddit", "", []), null);
  assert.equal(saved.reddit, null);
  assert.equal(counts([]).at(-1).counts.reddit, null);
  assert.equal(counts([end], [...items, post("reddit", 2, end)]).at(-1).counts.reddit, 1);
  const frozen = [{ windowStart: end, dailyActivity: { ...saved, reddit: 3 } }];
  assert.equal(activityDays([], [], end, 60, frozen, false, [end]).at(-1).counts.reddit, 3);
});

test("late Reddit discoveries raise a frozen count without double counting shared IDs", () => {
  const dailyActivity = { x:1, topics:0, replies:0, repliesPartial:false, reddit:1, redditPartial:true, redditEstimated:false };
  const entries = [post("reddit", 1, end), post("reddit", 1, end), post("reddit", 2, end)];
  const rows = activityDays(entries, [], end, 60, [{ windowStart:end, dailyActivity }]);
  assert.equal(rows.at(-1).counts.reddit,2);
  assert.equal(dailyActivity.reddit,1);
});

test("verified dates replace earlier estimates without double counting across days", () => {
  const dailyActivity = { x:0,topics:0,replies:0,repliesPartial:false,reddit:1,redditEstimated:true,redditPartial:false };
  const issues = [{ windowStart:"2026-12-17", dailyActivity }];
  const thread = post("reddit", 1, end);
  const rows = activityDays([thread], [], end, 60, issues, true);
  assert.equal(rows.at(-2).counts.reddit, 0);
  assert.equal(rows.at(-2).estimated, false);
  assert.equal(rows.at(-1).counts.reddit, 1);
  assert.equal(activityDays([], [], end, 60, issues).at(-2).counts.reddit, 1);
});
