const sections = ["today", "feed", "x", "nervos-talk", "reddit", "telegram", "analysis", "digest", "issue", "event", "methodology"] as const;
export type Section = typeof sections[number];
export type Action = "pdf" | "jpg" | "markdown" | "shareX" | "originals";
const kinds = ["view", "time", "pdf", "jpg", "markdown", "shareX", "originals"] as const;
export type Measurement = {
  section: Section;
  day: string;
  kind: typeof kinds[number];
  ms?: number;
  first?: boolean;
};

export function isSection(value: unknown): value is Section {
  return sections.some(section => section === value);
}

// Only logical pages appear in the analytics dashboard. Never forward a raw query string.
export function audiencePath(section: Section, reportingDay?: string) {
  if (section === "today") return "/";
  if (section === "feed") return "/discussions";
  if (section === "analysis") return "/analysis";
  if (section === "digest") return "/daily-briefing";
  if (section === "methodology") return "/methodology";
  if (section === "event") return "/event";
  if (section === "issue") return reportingDay && /^\d{4}-\d{2}-\d{2}$/.test(reportingDay)
    ? "/daily-briefing/" + reportingDay : "/daily-briefing/issue";
  return "/discussions/" + section;
}

export function parseMeasurement(value: unknown, now: number): Measurement | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { section, day, kind, ms, first } = value as Measurement;
  if (!isSection(section) || !kinds.includes(kind) || typeof day !== "string") return null;
  const utcDate = (t: number) => new Date(t).toISOString().slice(0, 10);
  // Attribute a final time report just after midnight to the page's opening day.
  if (day !== utcDate(now) && day !== utcDate(now - 86_400_000)) return null;
  if (kind === "time") {
    if (Object.keys(value).length !== 5 || typeof first !== "boolean" || typeof ms !== "number" ||
      !Number.isInteger(ms) || ms < 1 || ms > 60_000) return null;
    return { section, day, kind, ms, first };
  }
  return Object.keys(value).length === 3 ? { section, day: utcDate(now), kind } : null;
}
