"use client";

import { useMemo, useSyncExternalStore } from "react";

const utc = "UTC";
const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function readBrowserTimeZone() {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone || utc;
}

function subscribeToTimeZone(listener: () => void) {
  window.addEventListener("focus", listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.removeEventListener("focus", listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

export function useLocalTimeZone() {
  return useSyncExternalStore(subscribeToTimeZone, readBrowserTimeZone, () => utc);
}

export function useLocalTimeFormatter(options: Intl.DateTimeFormatOptions) {
  const timeZone = useLocalTimeZone();
  return useMemo(() => new Intl.DateTimeFormat("en-US", { ...options, timeZone }), [options, timeZone]);
}

export function localCalendarDay(value: number | string, timeZone: string) {
  const timestamp = typeof value === "number" ? new Date(value).valueOf() : Date.parse(value);
  if (!Number.isFinite(timestamp)) return "";
  let formatter = dayFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(timestamp);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  return year && month && day ? `${year.padStart(4, "0")}-${month}-${day}` : "";
}
