import type { PointerEvent } from "react";

// A phone may have only a few pixels per day. Keep the whole chart in view
// and let a horizontal drag scrub across adjacent days. Taps and arrow keys
// still use the native radio inputs, and vertical swipes scroll the page.
export function scrubDays(rows: readonly { date: string }[], select: (date: string) => void) {
  return (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || !(event.buttons & 1)) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((event.clientX - left) / width * rows.length);
    if (rows[index]) select(rows[index].date);
  };
}
