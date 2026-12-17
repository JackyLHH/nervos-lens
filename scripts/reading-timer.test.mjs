import assert from "node:assert/strict";
import test from "node:test";
import { startReadingTimer } from "../lib/reading-timer.ts";

function browser(t, focused = true) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  t.mock.method(performance, "now", () => Date.now());
  const handlers = new Map();
  function addEventListener(type, handler, { signal }) {
    handlers.set(type, handler);
    signal.addEventListener("abort", () => handlers.delete(type));
  }
  globalThis.window = { addEventListener, setTimeout, clearTimeout };
  globalThis.document = { addEventListener, visibilityState: "visible", hasFocus: () => focused };
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
  });
  const calls = [];
  const stop = startReadingTimer((ms, first) => calls.push([ms, first]));
  return {
    calls, stop, handlers,
    tick: ms => t.mock.timers.tick(ms),
    emit(type, isTrusted = true) {
      if (type === "focus" || type === "blur") focused = type === "focus";
      handlers.get(type)?.({ isTrusted });
    },
  };
}

test("only focused and visible time counts, with one first sample and idempotent disposal", t => {
  const { calls, stop, tick, emit, handlers } = browser(t, false);
  tick(20_000);
  emit("focus");
  tick(2_500);
  emit("blur");
  document.visibilityState = "hidden";
  emit("visibilitychange");
  tick(50_000);
  emit("focus");
  tick(5_000);
  document.visibilityState = "visible";
  emit("visibilitychange");
  tick(1_200);
  stop();
  stop();
  assert.equal(handlers.size, 0);
  tick(120_000);
  assert.deepEqual(calls, [[2_500, true], [1_200, false]]);
});

test("idle reading pauses at one minute and only trusted input restarts it", t => {
  const { calls, stop, tick, emit } = browser(t);
  tick(60_000);
  assert.deepEqual(calls, [[60_000, true]]);
  tick(10_000);
  emit("wheel", false);
  tick(20_000);
  emit("keydown");
  tick(5_000);
  stop();
  assert.deepEqual(calls, [[60_000, true], [5_000, false]]);
});

test("checkpoints do not extend the deadline, even if a timer runs late", t => {
  const { calls, stop, tick, emit } = browser(t);
  tick(45_000);
  emit("pointermove");
  tick(15_000);
  assert.deepEqual(calls, [[60_000, true]]);
  tick(30_000);
  emit("touchmove");
  tick(15_000);
  tick(15_000);
  tick(80_000);
  stop();
  assert.deepEqual(calls, [[60_000, true], [60_000, false], [30_000, false]]);
});

test("back-forward cache restoration resumes the same view without hidden time", t => {
  const { calls, stop, tick, emit } = browser(t);
  emit("pagehide");
  tick(1_000);
  emit("pageshow");
  tick(500);
  emit("pagehide");
  emit("visibilitychange");
  emit("pointerdown");
  tick(120_000);
  emit("pageshow");
  tick(1_500);
  stop();
  assert.deepEqual(calls, [[500, true], [1_500, false]]);
});
