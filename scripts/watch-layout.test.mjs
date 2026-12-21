import assert from "node:assert/strict";
import test from "node:test";
import { compactWatchCount, fitWatchList } from "../lib/watch-layout.ts";

test("fit the nearest complete prefix as the summary and developer rankings change height", t => {
  globalThis.getComputedStyle = node => ({ display: node.display });
  t.after(() => { delete globalThis.getComputedStyle; });
  let footer = 380;
  let summary = 160;
  let measuring = false;
  const pair = {
    display: "grid",
    setAttribute() { measuring = true; },
    removeAttribute() { measuring = false; },
    querySelector: () => ({ getBoundingClientRect: () => ({ bottom: measuring ? footer : 800 }) }),
  };
  const list = {
    closest: () => pair,
    children: [65, 120, 180, 270, 325].map(offset => ({
      getBoundingClientRect: () => ({ bottom: summary + offset }),
    })),
  };
  function expectRows(count) {
    assert.equal(fitWatchList(list, compactWatchCount), count);
    assert.equal(measuring, false);
    list.children.forEach((row, i) => assert.equal(row.hidden, i >= count));
  }
  expectRows(3);
  summary = 320;
  expectRows(1);
  footer = 570;
  expectRows(4);
  summary = 200;
  expectRows(5);
  pair.display = "block";
  expectRows(2);
  pair.display = "grid";
  expectRows(5);
  summary = 650;
  expectRows(1);
});

test("an unpaired edition keeps its compact preview even when there are fewer candidates", () => {
  for (const n of [0, 1, 2, 5]) {
    const list = { children: Array.from({ length: n }, () => ({})), closest: () => null };
    assert.equal(fitWatchList(list, compactWatchCount), Math.min(n, 2));
  }
});
