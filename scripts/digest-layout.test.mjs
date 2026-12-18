import assert from "node:assert/strict";
import test from "node:test";
import { balanceDigest } from "../lib/digest-layout.ts";

const fixedWidth = heights => balanceDigest({ 50: heights }).columns;

test("read down the first column before numbering the long apps section", () => {
  const columns = fixedWidth([115, 316, 128]);
  assert.deepEqual(columns, [[0, 2], [1]]);
  assert.deepEqual(columns.flat().map(index => ["Protocol", "Apps", "DAOs"][index]), ["Protocol", "DAOs", "Apps"]);
  assert.deepEqual(fixedWidth([316, 115, 128]), [[0], [1, 2]]);
});

test("a long final section can have an entire column", () => {
  assert.deepEqual(fixedWidth([120, 120, 120, 360]), [[0, 1, 2], [3]]);
  assert.deepEqual(fixedWidth([100, 95, 60, 55, 10]), [[0, 2], [1, 3, 4]]);
});

test("break ties by keeping the editorial order and keep fractional heights", () => {
  assert.deepEqual(fixedWidth([100, 100, 100, 100]), [[0, 1], [2, 3]]);
  assert.deepEqual(fixedWidth([100.5, 100.5, 100, 100]), [[0, 2], [1, 3]]);
  assert.deepEqual(fixedWidth([]), []);
  assert.deepEqual(fixedWidth([80]), [[0]]);
  assert.deepEqual(fixedWidth([320, 40]), [[0], [1]]);
});

test("all six topics are preserved exactly once and each column is in source order", () => {
  const heights = [300.5, 100, 100, 100, 60, 60];
  const columns = fixedWidth(heights);
  assert.deepEqual(columns.flat().sort((a, b) => a - b), heights.map((_, i) => i));
  for (const col of columns) assert.deepEqual(col, col.toSorted((a, b) => a - b));
  assert.equal(Math.max(...columns.map(col => col.reduce((sum, i) => sum + heights[i], 0))), 360.5);
});

test("give extra width to the long column only for a measurable saving", () => {
  assert.deepEqual(balanceDigest({
    50: [100, 280, 120], 46: [110, 310, 130], 54: [95, 242, 105],
  }), { columns: [[0, 2], [1]], split: 46 });
  assert.equal(balanceDigest({ 50: [100, 120], 48: [103, 120], 52: [98, 118] }).split, 50);
  assert.equal(balanceDigest({ 50: [160, 100], 48: [170, 110], 52: [145, 94] }).split, 52);
});
