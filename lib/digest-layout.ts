// Also passed to Playwright for the static editions. Keep this self-contained.
// Read every height before writing styles so changing sides never forces a
// synchronous reflow between measurements. Both columns have the same width.
export function balanceDigest(sections: HTMLElement[]) {
  const heights = sections.map(section => section.getBoundingClientRect().height);
  let left = 0;
  let right = 0;
  sections.forEach((section, index) => {
    const side = left <= right ? "left" : "right";
    section.style.setProperty("--digest-side", side);
    if (side === "left") left += heights[index];
    else right += heights[index];
  });
}
