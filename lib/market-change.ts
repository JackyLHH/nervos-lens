export function previousMarketDay(day: string): string {
  return new Date(Date.parse(day + "T00:00:00Z") - 86_400_000).toISOString().slice(0, 10);
}

// Use the source observations. Rounding the displayed CKB price first can
// change both the reported percentage and whether a movement is visible.
export function dailyChange(current: number | null | undefined, previous: number | null | undefined) {
  if (current == null || previous == null || current <= 0 || previous <= 0
    || !Number.isFinite(current) || !Number.isFinite(previous)) return null;
  const percent = Math.abs((current - previous) / previous) * 100;
  if (!Number.isFinite(percent)) return null;
  const direction = current > previous ? "up" : current < previous ? "down" : "flat";
  const amount = percent > 0 && percent < 0.01 ? "<0.01%" : percent.toFixed(2) + "%";
  return { direction, amount } as const;
}
