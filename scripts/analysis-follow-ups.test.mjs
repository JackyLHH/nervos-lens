import assert from "node:assert/strict";
import test from "node:test";
import { selectReplies, selectWatchItems } from "../lib/analysis-follow-ups.ts";

test("forum preview highlights citations, but the report opens all replies unless explicitly filtered", () => {
  const question = { title: "Wallet", kind: "Question", reply: { author: "Alice", summary: "Which version?" } };
  const update = { date: "2026-12-16", title: "Wallet", kind: "Update", picked: true,
    reply: { author: "Bob", summary: "Version 2 is live", isTopicAuthor: true } };
  const other = { title: "Fiber", kind: "Reply", reply: { author: "Bob", summary: null } };
  const replies = [question, update, other];
  const preview = selectReplies(replies, { expanded: false });
  assert.deepEqual(preview.filtered, [update]);
  assert.equal(preview.browseCount, 3);
  const results = options => selectReplies(replies, { expanded: true, ...options }).filtered;
  assert.deepEqual(results(), [question, update, other]);
  assert.deepEqual(results({ replyDate: "2026-12-16", q: "wallet" }), [update]);
  assert.deepEqual(results({ choice: "briefings" }), [update]);
  assert.deepEqual(results({ choice: "authors", q: "  @BOB " }), [update]);
  assert.deepEqual(results({ choice: "questions", q: "bob" }), []);
  assert.deepEqual(results({ choice: "updates", q: "version" }), [update]);
  assert.deepEqual(results({ q: "wallet", sort: "oldest" }), [update, question]);
  assert.deepEqual(replies, [question, update, other]);
});

test("watch searches include older evidence and keep counts for other statuses available", () => {
  const update = detail => ({ stories: [{ detail }] });
  const recent = { status: "updated", daysSinceUpdate: 0,
    thread: { question: "Release date", updates: [update("Postponed"), update("Tested on Fiber")] } };
  const past = { status: "resolved", daysSinceUpdate: 4, thread: { question: "Fiber launch", updates: [] } };
  const unrelated = { status: "open", daysSinceUpdate: 7, thread: { question: "Grant votes", updates: [] } };
  const history = [recent, past, unrelated];
  const search = { expanded: true, q: " FIBER ", sort: "oldest" };
  const selected = selectWatchItems(history, { ...search, choice: "updated" });
  assert.deepEqual(selected.matches, [recent, past]);
  assert.deepEqual(selected.rows, [recent]);
  assert.deepEqual(selectWatchItems(history, search).rows, [past, recent]);
  assert.deepEqual(selectWatchItems(history, { ...search, choice: "open" }).rows, []);
  assert.deepEqual(selectWatchItems(history, { expanded: true }).rows, [recent, past, unrelated]);
});
