import assert from "node:assert/strict";
import test from "node:test";
import { plotScale, recordedWindow, sumVisible } from "../lib/activity-plot.ts";

test("activity totals cover only visible sources and preserve missing vs zero", () => {
  assert.equal(sumVisible([]), null);
  assert.equal(sumVisible([null, null]), null);
  assert.equal(sumVisible([null, 0]), 0);
  assert.equal(sumVisible([22, 41, null, 63]), 126);
  for (const peak of [0, 1, 3, 7, 22, 60, 423, 9999]) {
    const { step, max } = plotScale(peak);
    assert.ok(step > 0 && Number.isInteger(step) && max >= peak && max === 4 * step);
  }
});

test("a short history starts with the first record, retaining internal gaps and the end date", () => {
  assert.deepEqual(recordedWindow([null, null, 0, null, 8, null], n => n !== null), [0, null, 8, null]);
  assert.deepEqual(recordedWindow([null, null], n => n !== null), []);
});
