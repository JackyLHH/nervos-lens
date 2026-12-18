"use client";

import { inject, pageview } from "@vercel/analytics";
import { useEffect } from "react";
import { audiencePath, type Action, type Measurement, type Section } from "../lib/audience";
import { startReadingTimer } from "../lib/reading-timer";
import { siteOrigin, vercelOrigin } from "../lib/site-origins";

function report(measurement: Measurement) {
  void fetch("/api/audience", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(measurement), keepalive: true, referrerPolicy: "origin",
    credentials: "omit", mode: "same-origin",
  }).catch(() => undefined);
}

function actionFor(link: HTMLAnchorElement): Action | undefined {
  const format = link.dataset.download;
  if (format === "pdf" || format === "jpg" || format === "markdown") return format;
  if (link.matches(".pdf-tool")) return "pdf";
  if (link.matches(".share-download")) return "jpg";
  if (link.matches(".digest-download")) return "markdown";
  if (link.matches(".share-x")) return "shareX";
  if (link.matches(".topic-title, .today-summary-source") && link.origin !== location.origin) return "originals";
}

let initialized = false;
function countPage(path: string) {
  if (!initialized) {
    inject({
      framework: "next", disableAutoTrack: true,
      beforeSend(event) {
        if (event.type !== "pageview") return null;
        const url = new URL(event.url, location.origin);
        url.search = "";
        url.hash = "";
        return { ...event, url: url.href };
      },
    });
    initialized = true;
  }
  pageview({ route: path, path });
}

export function AudienceTracker({ section, reportingDay }: { section: Section; reportingDay?: string }) {
  const path = audiencePath(section, reportingDay);
  useEffect(() => {
    if ((location.origin !== siteOrigin && location.origin !== vercelOrigin) ||
      navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return;
    let stop: (() => void) | undefined;

    function start() {
      if (document.visibilityState !== "visible" || stop) return;
      const day = new Date().toISOString().slice(0, 10);
      countPage(path);
      report({ section, day, kind: "view" });
      stop = startReadingTimer((ms, first) => report({ section, day, kind: "time", ms, first }));
    }

    function click(event: MouseEvent) {
      // Ignore programmatic downloads when Post on X prepares an attachment.
      if (!stop || !event.isTrusted || !(event.target instanceof Element)) return;
      const link = event.target.closest("a");
      const kind = link && actionFor(link);
      if (kind) report({ section, day: new Date().toISOString().slice(0, 10), kind });
    }

    start();
    document.addEventListener("visibilitychange", start);
    document.addEventListener("click", click, true);
    return () => {
      document.removeEventListener("visibilitychange", start);
      document.removeEventListener("click", click, true);
      stop?.();
    };
  }, [path, section]);
  return null;
}
