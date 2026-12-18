import assert from "node:assert/strict";
import test from "node:test";
import { discussionContext, isDiscussionNotes } from "../lib/discussion-notes.ts";

const x = "https://x.com/example/status/1";
const talk = "https://talk.nervos.org/t/321/2";
const cited = new Set([x, talk]);
const topic = { name: "Fiber payments", sources: [x, talk, "telegram:1"], comparison: "Posts shared demos. Testers discussed retries." };
const followUp = { id: "payment-status", status: "open", question: "Was the retry tested?", sources: [talk] };
const notes = { topics: [topic], followUps: [followUp] };
const issue = (day, status = "open") => ({
  windowStart: day + "T00:00:00.000Z",
  highlights: [{ detail: "Public update " + day, urls: [x, talk] }],
  discussionNotes: { topics: [topic], followUps: [{ ...followUp, status }] },
});

test("only references to published highlights and same-day anonymous paragraphs are accepted", () => {
  const valid = n => isDiscussionNotes(n, cited, 1);
  assert.ok(valid(notes));
  assert.ok(!isDiscussionNotes(notes, cited, 0));
  for (const ref of ["https://x.com/example/status/2", "https://t.me/sample/1", "telegram:0", "telegram:2", "telegram:012", 1]) {
    assert.ok(!valid({ ...notes, topics: [{ ...topic, sources: [ref] }] }));
  }
  assert.ok(!valid({ ...notes, topics: [topic, { ...topic, name: "FIBER PAYMENTS" }] }));
  assert.ok(!valid({ ...notes, topics: [{ ...topic, comparison: "@someone" }] }));
  assert.ok(!valid({ ...notes, topics: [{ ...topic, sources: [talk] }] }));
  assert.ok(!valid({ ...notes, followUps: [followUp, followUp] }));
  for (const patch of [{ status: "fixed" }, { question: "@someone" }, { message: "private" }, { id: "" }, { sources: [] }]) {
    assert.ok(!valid({ ...notes, followUps: [{ ...followUp, ...patch }] }));
  }
});

test("topic windows use UTC reporting dates, combine shared citations once and never substitute newer Telegram text", () => {
  const days = ["2026-12-18", "2026-12-17", "2026-12-11", "2026-12-10"];
  const archive = days.map(day => issue(day));
  const telegram = [{ date: days[0], paragraphs: ["Future"] }, { date: days[1], paragraphs: ["Anonymous summary"] }];
  const { forTopic } = discussionContext(archive, telegram, days[1]);
  const today = forTopic("FIBER PAYMENTS", days[1]);
  assert.deepEqual(today, [{ date: days[1], comparison: topic.comparison, stories: [
    { detail: "Public update 2026-12-17", urls: [x, talk] }, { detail: "Anonymous summary", urls: [] },
  ] }]);
  assert.deepEqual(forTopic(topic.name, days[2]).map(s => s.date), [days[1], days[2]]);
  assert.deepEqual(forTopic("Fiber", days[2]), []);
});

test("stable IDs attach the earlier history to recent updates without leaking later resolutions into archives", () => {
  const archive = [issue("2026-12-18", "resolved"), issue("2026-12-17", "responded"), issue("2026-12-01")];
  const history = end => discussionContext(archive, [], end).threads.map(t => t.updates.map(u => u.status));
  assert.deepEqual(history("2026-12-18"), [["resolved", "responded", "open"]]);
  assert.deepEqual(history("2026-12-17"), [["responded", "open"]]);
  assert.deepEqual(history("2026-12-01"), [["open"]]);
  assert.deepEqual(history("2026-12-25"), []);
  const legacy = { ...archive[0], discussionNotes: undefined };
  assert.deepEqual(discussionContext([legacy], [], "2026-12-18").threads, []);
});
