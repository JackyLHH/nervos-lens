import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: {
    contents: 'export * from "./app/analysis-share-series"; export { ink } from "./app/analysis-share-pen";',
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: "esm",
});
const { ink, paintActivity, paintPrice, paintTrend } = await import(
  "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64")
);

const dates = ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"];

// Capture the chart's drawing commands without a browser or native canvas dependency.
function recorder() {
  const labels = [], points = [], segments = [], gaps = [];
  const pen = {
    w: 1000, h: 336,
    text(value) { labels.push(value); },
    line(x1, y1, x2, y2, color) {
      assert.ok([x1, y1, x2, y2].every(Number.isFinite));
      if (color === ink.blue) segments.push([x1, x2]);
    },
    rect() {},
    ctx: {
      save() {}, restore() {}, clip() {}, beginPath() {}, fill() {},
      rect(x) { gaps.push(x); },
      arc(x, y) { assert.ok(Number.isFinite(y)); points.push(x); },
    },
  };
  return { pen, labels, gaps, points, segments };
}

test("shared activity totals follow the visible sources and distinguish zero from missing", () => {
  const x = { name: "X", color: ink.black, values: [0, null, 4, 31], partial: false };
  const talk = { name: "Nervos Talk", color: ink.red, values: [0, null, 7, 2], partial: true };
  function draw(selected, series) {
    const chart = recorder();
    paintActivity(chart.pen, { dates, selected, series, partial: true, estimated: false });
    return chart;
  }
  const both = draw(dates[2], [x, talk]);
  const total = ({ labels }) => labels[labels.indexOf("Recorded items") + 1];
  assert.equal(total(both), "11");
  assert.ok(both.labels.includes("7*"));
  assert.equal(total(draw(dates[2], [x])), "4");
  assert.equal(total(draw(dates[0], [x])), "0");
  assert.equal(total(draw(dates[1], [x])), "—");
  assert.equal(both.gaps.length, 1);
  assert.deepEqual(draw(dates[0], []).labels, ["All sources hidden"]);
});

test("the shared price line stops at gaps and preserves isolated prices and neutral sentiment", () => {
  const { pen, labels, gaps, points, segments } = recorder();
  const rows = [0.002, 0.002, null, 0.002].map((close, i) => ({
    date: dates[i], close, balance: i === 1 ? null : 0, partial: false,
  }));
  paintPrice(pen, { rows, selected: dates[3] });
  assert.equal(points.length, 3);
  assert.deepEqual(segments, [[points[0], points[1]]]);
  assert.equal(gaps.length, 1);
  assert.ok(labels.includes("0 pp"));
  assert.ok(labels.includes("$0.00200"));
});

test("the shared mood trend marks missing estimates and excludes them from the coverage count", () => {
  const { pen, labels, gaps } = recorder();
  const days = dates.map((date, i) => ({ date, mood: i === 1 ? null : { positive: 0, neutral: 80, negative: 20 } }));
  paintTrend(pen, { days, selected: dates[1] });
  assert.equal(gaps.length, 1);
  assert.equal(labels.filter(label => label === "—").length, 3);
  assert.ok(labels.includes("3 of 4"));
});
