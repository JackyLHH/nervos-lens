import assert from "node:assert/strict";
import test from "node:test";
import { countTalkReplies, selectTalkTopics, countTalkActivity } from "../lib/talk-feed.ts";
import { talkReplySummary } from "../lib/talk-reply-summary.ts";

const now = Date.parse("2026-12-18T14:25:32Z");
const day = 86_400_000;
const time = (days, offset = 0) => new Date(now - days * day + offset).toISOString();
const topic = (id, days, replies) => ({
  id, source: "nervos-talk", author: "Ali", title: "Progress", publishedAt: time(days),
  updatedAt: time(0), replyCount: 89, talkReplies: replies.map((days, i) => ({
    publishedAt: time(days), id: id * 100 + i, author: "Person" + i,
  })),
});
const items = [topic(1, 131, [0, 0.5, 7, 30]), topic(2, 1, [0.25]), topic(3, 5, []),
  topic(4, 35, []), topic(5, 45, [31]), topic(6, 24, [8])];

test("one active topic per thread, independent replies in rolling windows and no bumps", () => {
  const counts = countTalkActivity(items, now);
  assert.deepEqual(counts, {
    topics: { last24Hours: 2, last7Days: 3, last30Days: 4 },
    replies: { last24Hours: 3, last7Days: 4, last30Days: 6 },
  });
  assert.deepEqual(selectTalkTopics(items, now, 1, "new").map(p => p.id), [2]);
  assert.deepEqual(selectTalkTopics(items, now, 7, "active").map(p => p.id), [1, 2, 3]);
  assert.deepEqual(selectTalkTopics(items, now, 30, "new").map(p => p.id), [2, 3, 6]);
  assert.equal(selectTalkTopics(items, now, 1, "active", "@person2").length, 0);
  assert.equal(selectTalkTopics(items, now, 7, "active", "@person2").length, 1);
  assert.equal(selectTalkTopics(items, now + 1, 1, "new").length, 0);
  assert.equal(items[0].talkReplies.length, 4);
  assert.equal(items[0].replyCount, 89);
});

test("60-day totals include replies to old threads and reflect matching topics, not lifetime metrics", () => {
  const rows = [topic(1, 131, [1, 60, 61]), topic(2, 60, [35]), topic(3, 2, []), topic(4, 61, [61])];
  const active = selectTalkTopics(rows, now, 60, "active");
  assert.deepEqual(active.map(t => t.id), [1, 2, 3]);
  assert.equal(countTalkReplies(active), 3);
  const recent = selectTalkTopics(rows, now, 60, "new");
  assert.deepEqual(recent.map(t => t.id), [2, 3]);
  assert.equal(countTalkReplies(recent), 1);
  const matching = selectTalkTopics(rows, now, 60, "active", "@person1");
  assert.deepEqual(matching.map(t => t.id), [1]);
  assert.equal(countTalkReplies(matching), 2);
  assert.equal(selectTalkTopics(rows, now + 1, 60, "active", "@person1").length, 0);
  assert.equal(selectTalkTopics(rows, now, 60, "active", "@person2").length, 0);
  assert.deepEqual(countTalkActivity(rows, now).topics, { last24Hours: 1, last7Days: 2, last30Days: 2 });
});

test("readable bounded English preview omits quoted material, markup, links and code", () => {
  const cooked = '<aside class="quote"><blockquote>Not my words</blockquote></aside><p>Fixed A &amp; B.</p><pre>private</pre>';
  assert.equal(talkReplySummary({ cooked }), "Fixed A & B.");
  assert.equal(talkReplySummary({ raw: "[quote]claim[/quote]Correction https://example.com/" }), "Correction");
  assert.equal(talkReplySummary({ raw: "新的发言" }), null);
  assert.equal(talkReplySummary({ raw: "An English name", babel_detected_locale: "es" }), null);
  assert.equal(talkReplySummary({ cooked: '<img src="https://example.com">' }), null);
  const text = "The updated test build contains a new toolbar and several fixes.";
  assert.equal(talkReplySummary({ raw: "Thanks. " + text + " More details.".repeat(32) }), text);
  assert.ok(talkReplySummary({ raw: "word ".repeat(600) }).length <= 210);
});
