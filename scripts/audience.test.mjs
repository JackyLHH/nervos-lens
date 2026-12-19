import test from "node:test";
import assert from "node:assert/strict";
import { audiencePath, parseMeasurement } from "../lib/audience.ts";

const now = Date.parse("2026-12-17T00:03:00Z");
const view = { section: "feed", kind: "view", day: "2026-12-17" };

test("public views map to distinct, bounded paths without raw search terms", () => {
  assert.equal(audiencePath("today"), "/");
  assert.equal(audiencePath("feed"), "/discussions");
  assert.equal(audiencePath("nervos-talk"), "/discussions/nervos-talk");
  assert.equal(audiencePath("digest"), "/daily-briefing");
  assert.equal(audiencePath("issue", "2026-12-16"), "/daily-briefing/2026-12-16");
  assert.equal(audiencePath("issue", "2026-12-16?query=private"), "/daily-briefing/issue");
  assert.equal(audiencePath("x", "irrelevant"), "/discussions/x");
});

for (const section of ["analysis", "methodology"]) {
  test(`${section} has a dedicated analytics path and accepts view and reading time`, () => {
    const page = { ...view, section };
    const reading = { ...page, kind: "time", ms: 4200, first: true };
    assert.equal(audiencePath(section, "2026-12-16"), "/" + section);
    assert.deepEqual(parseMeasurement(page, now), page);
    assert.deepEqual(parseMeasurement(reading, now), reading);
    assert.equal(parseMeasurement({ ...page, section: section + "?source=x" }, now), null);
  });
}

test("only supported actions and whitelisted fields are accepted", () => {
  for (const kind of ["view", "pdf", "jpg", "markdown", "shareX", "originals"]) {
    assert.deepEqual(parseMeasurement({ ...view, kind }, now), { ...view, kind });
  }
  for (const input of [null, [], { ...view, section: "admin" }, { ...view, kind: "bad" },
    { ...view, search: "private" }, { ...view, day: "2026-12-19" }]) {
    assert.equal(parseMeasurement(input, now), null);
  }
});

test("time deltas are bounded and can finish across midnight", () => {
  const sample = { ...view, kind: "time", ms: 5320, first: true, day: "2026-12-16" };
  assert.deepEqual(parseMeasurement(sample, now), sample);
  for (const partial of [{ first: 1 }, { ms: -1 }, { ms: 0 }, { ms: 60001 }, { ms: 0.2 }, { day: "2026-12-15" }]) {
    assert.equal(parseMeasurement({ ...sample, ...partial }, now), null);
  }
});
