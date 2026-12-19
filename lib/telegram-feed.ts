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
