// Stacked layouts and dated editions have no adjacent column to match.
export const compactWatchCount = 2;

// Keep this function self-contained. The print renderer runs it in Chromium
// after the final fonts have loaded, using the sheet's own dimensions.
export function fitWatchList(list: HTMLElement, compactCount: number) {
  const rows = Array.from(list.children) as HTMLElement[];
  const pair = list.closest(".edition-pair");
  const activity = pair?.querySelector(".developer-activity");
  let count = Math.min(compactCount, rows.length);

  if (pair && activity && getComputedStyle(pair).display === "grid") {
    // Temporarily remove the right column's contribution to the grid height.
    // Otherwise the last selection stretches the left side and biases the next.
    pair.setAttribute("data-fitting-watch", "");
    try {
      const target = activity.getBoundingClientRect().bottom;
      let best = Infinity;
      for (const [index, row] of rows.entries()) {
        const distance = Math.abs(row.getBoundingClientRect().bottom - target);
        if (distance > best) break;
        best = distance;
        count = index + 1;
      }
    } finally {
      pair.removeAttribute("data-fitting-watch");
    }
  }

  rows.forEach((row, index) => {
    const hide = index >= count;
    if (row.hidden !== hide) row.hidden = hide;
  });
  return count;
}
