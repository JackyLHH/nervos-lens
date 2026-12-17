const idleMs = 60_000;
const checkpointMs = 60_000;

// One instance per page view. Report only unreported foreground time.
export function startReadingTimer(report: (activeMs: number, first: boolean) => void): () => void {
  const controller = new AbortController();
  const options = { passive: true, signal: controller.signal };
  let shown = true;
  let first = true;
  let started: number | null = null;
  let idleAt = 0;
  let timer: number | undefined;

  function foreground() {
    return shown && document.visibilityState === "visible" && document.hasFocus();
  }

  function pause() {
    window.clearTimeout(timer);
    if (started === null) return;
    // Timers may run late. Never credit time beyond the last input's idle deadline.
    let remaining = Math.round(Math.min(performance.now(), idleAt) - started);
    started = null;
    while (remaining > 0) {
      const delta = Math.min(remaining, checkpointMs);
      report(delta, first);
      first = false;
      remaining -= delta;
    }
  }

  function check() {
    if (started === null) return;
    const now = performance.now();
    if (!foreground() || now >= idleAt) return pause();
    if (now - started >= checkpointMs) {
      pause();
      started = now;
    }
    timer = window.setTimeout(check, Math.ceil(Math.min(idleAt, started + checkpointMs) - now));
  }

  function resume() {
    if (!foreground()) return;
    const now = performance.now();
    if (started !== null && now >= idleAt) pause();
    idleAt = now + idleMs;
    if (started === null) {
      started = now;
      timer = window.setTimeout(check, Math.min(idleMs, checkpointMs));
    }
  }

  function input(event: Event) {
    if (event.isTrusted) resume();
  }

  for (const type of ["keydown", "pointerdown", "pointermove", "wheel", "touchmove"]) {
    window.addEventListener(type, input, options);
  }
  document.addEventListener("visibilitychange", () => foreground() ? resume() : pause(), options);
  window.addEventListener("focus", resume, options);
  window.addEventListener("blur", pause, options);
  window.addEventListener("pagehide", () => { shown = false; pause(); }, options);
  window.addEventListener("pageshow", () => { shown = true; resume(); }, options);
  resume();

  return () => {
    controller.abort();
    pause();
  };
}
