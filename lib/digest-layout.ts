// Indices refer to the non-empty categories after removing the lead.
export type DigestLayout = { columns: number[][]; split: number };
export const digestWidths = [50, 48, 52, 46, 54];

// Try every partition with the first topic on the left (at most 31 splits
// for six categories). A late, long topic can have a whole column to itself.
export function balanceDigest(samples: Record<number, readonly number[]>): DigestLayout {
  const count = samples[50].length;
  if (count < 2) return { columns: count ? [[0]] : [], split: 50 };

  let best: DigestLayout = { columns: [], split: 50 };
  let bestScore = Infinity;
  let fewestMoves = Infinity;
  for (const split of digestWidths) {
    const leftHeights = samples[split], rightHeights = samples[100 - split];
    if (!leftHeights || !rightHeights) continue;
    for (let mask = 1; mask < (1 << count) - 1; mask += 2) {
      const left: number[] = [], right: number[] = [];
      let leftHeight = 0, rightHeight = 0, moves = 0;
      for (let i = 0; i < count; i++) {
        if (mask & (1 << i)) {
          left.push(i);
          leftHeight += leftHeights[i];
          moves += right.length;
        } else {
          right.push(i);
          rightHeight += rightHeights[i];
        }
      }
      // Require a real saving (4 or 8 print pixels) before moving the rule.
      const score = Math.max(leftHeight, rightHeight) + 2 * Math.abs(50 - split);
      if (score < bestScore || (score === bestScore && split === best.split && moves < fewestMoves)) {
        best = { columns: [left, right], split };
        bestScore = score;
        fewestMoves = moves;
      }
    }
  }
  return best;
}
