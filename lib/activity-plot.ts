// All values are counts. Missing days contribute no segment, not a zero observation.
export function plotScale(peak: number) {
  const power = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, peak) / 4)));
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(n => n * power)
    .find(n => Number.isInteger(n) && n * 4 >= peak) ?? 10 * power;
  return { step, max: step * 4 };
}

export function sumVisible(values: readonly (number | null)[]) {
  return values.every(n => n === null) ? null : values.reduce<number>((sum, n) => sum + (n ?? 0), 0);
}

export function recordedWindow<T>(rows: T[], recorded: (row: T) => boolean) {
  const first = rows.findIndex(recorded);
  return first < 0 ? [] : rows.slice(first);
}
