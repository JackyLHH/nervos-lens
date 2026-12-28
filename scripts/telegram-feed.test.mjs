import assert from "node:assert/strict";
import test from "node:test";
import { selectTelegramDays, telegramCardStats } from "../lib/telegram-feed.ts";

const summaries = Object.freeze([0, 2, 6, 7, 29, 30, 59, 60].map(offset => ({
  date: new Date(Date.parse("2028-03-01") - offset * 86_400_000).toISOString().slice(0, 10),
  messageCount: offset + 1, participantCount: 1,
})));

test("Telegram uses complete UTC dates ending on the latest summary, including leap day and gaps", () => {
  for (const [days, count, messages] of [[1, 1, 1], [7, 3, 11], [30, 5, 49], [60, 7, 140]]) {
    assert.deepEqual(selectTelegramDays(summaries, days), { items: summaries.slice(0, count), messages });
  }
  assert.deepEqual(selectTelegramDays([], 60), { items: [], messages: 0 });
});

test("the card distinguishes verified people, partial history and stale totals", () => {
  const snapshot = { through: summaries[0].date, last7Days: { count: 2, matchedDays: 3 }, last30Days: { count: 3, matchedDays: 4 } };
  const stats = telegramCardStats(summaries, snapshot);
  assert.deepEqual(stats.last24Hours, { messages: 1, users: 1, partialDays: null });
  assert.deepEqual(stats.last7Days, { messages: 11, users: 2, partialDays: null });
  assert.deepEqual(stats.last30Days, { messages: 49, users: 3, partialDays: 4 });
  assert.equal(telegramCardStats(summaries.slice(1), snapshot).last7Days.users, undefined);
  assert.equal(telegramCardStats([], snapshot).last24Hours.users, undefined);
});
