// Telegram reports completed UTC days. Anchor to the most recent published
// summary, like the source card. Missing days never extend the window.
export function selectTelegramDays<T extends { date: string; messageCount: number }>(
  summaries: readonly T[], days: number,
) {
  const latest = summaries[0]?.date;
  if (!latest) return { items: [], messages: 0 };
  const end = Date.parse(latest);
  const start = end - (days - 1) * 86_400_000;
  const items = summaries.filter(({ date }) => {
    const time = Date.parse(date);
    return time >= start && time <= end;
  });
  return { items, messages: items.reduce((sum, item) => sum + item.messageCount, 0) };
}

type WindowCount = { count: number | null; matchedDays: number };

export function telegramCardStats(
  summaries: readonly { date: string; messageCount: number; participantCount: number }[],
  snapshot: { through: string; last7Days: WindowCount; last30Days: WindowCount },
) {
  const latest = summaries[0];
  function period(days: number, aggregate: WindowCount) {
    const { items, messages } = selectTelegramDays(summaries, days);
    const { count, matchedDays } = aggregate;
    const valid = snapshot.through === latest?.date && Number.isSafeInteger(matchedDays)
      && matchedDays > 0 && matchedDays <= items.length && count !== null
      && Number.isSafeInteger(count) && count >= 0 && count <= messages;
    return {
      messages,
      users: valid ? count : undefined,
      partialDays: valid && matchedDays < items.length ? matchedDays : null,
    };
  }
  return {
    last24Hours: { messages: latest?.messageCount, users: latest?.participantCount, partialDays: null },
    last7Days: period(7, snapshot.last7Days),
    last30Days: period(30, snapshot.last30Days),
  };
}
