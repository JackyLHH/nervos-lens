export const reports = {
  projects: "Project Spotlight",
  forum: "Forum Follow-ups",
  watch: "What to Watch",
  daily: "Daily Figures",
};
export type Report = keyof typeof reports;

export function readReport(name: string | null): Report | null {
  return name && Object.hasOwn(reports, name) ? name as Report : null;
}

// Only carry over filters that the destination understands. In particular,
// searches and sort keys have different meanings in each list.
export function analysisHref(from: Pick<URLSearchParams, "get">, to: Report | null) {
  const params = new URLSearchParams({ view: "analysis" });
  if (to) params.set("report", to);
  if (from.get("days") === "30") params.set("days", "30");
  if (!readReport(from.get("report"))) {
    for (const name of ["forum", "watch"]) {
      const key = name + "Filter";
      const value = from.get(key);
      if (value && (to === name || !to)) params.set(key, value);
    }
  }
  return "/?" + params.toString();
}

export function compareFigures(a: number | null, b: number | null, ascending: boolean) {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  return ascending ? a - b : b - a;
}
