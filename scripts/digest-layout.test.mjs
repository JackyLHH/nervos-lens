import assert from "node:assert/strict";
import test from "node:test";
import { balanceDigest } from "../lib/digest-layout.ts";

function columns(heights) {
  const sides = [];
  balanceDigest(heights.map((height, index) => ({
    getBoundingClientRect: () => ({ height }),
    style: {
      setProperty(name, value) {
        assert.equal(name, "--digest-side");
        sides[index] = value;
      },
    },
  })));
  return sides;
}

test("place the third topic under the shorter opening topic, favouring the left on ties", () => {
  assert.deepEqual(columns([115, 316, 128]), ["left", "right", "left"]);
  assert.deepEqual(columns([316, 115, 128]), ["left", "right", "right"]);
  assert.deepEqual(columns([115, 115, 128]), ["left", "right", "left"]);
});

test("use cumulative heights for later topics and keep fractional line heights", () => {
  assert.deepEqual(columns([300.5, 100, 100, 100, 60, 60]), ["left", "right", "right", "right", "right", "left"]);
  assert.deepEqual(columns([]), []);
  assert.deepEqual(columns([80]), ["left"]);
});
