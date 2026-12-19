// Shared with the Node renderer. The website limit counts editions, not elapsed days.
export const siteArchiveLimit = 17;
const repository = "JackyLHH/nervos-lens-archive";
export const fullArchiveUrl = "https://github.com/" + repository;

type IssueWindow = { windowStart: string; windowEnd: string };

export function siteArchiveIssues<T extends { windowStart: string }>(issues: readonly T[]): T[] {
  return [...issues].sort((a, b) => b.windowStart.localeCompare(a.windowStart)).slice(0, siteArchiveLimit);
}

function validDay(day: string) {
  const time = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) : NaN;
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}

function folder(day: string) {
  if (!validDay(day)) throw new Error("Invalid reporting date.");
  return day.slice(0, 4) + "/" + day.slice(5, 7) + "/" + day + "/";
}

export function archiveFolderUrl(day: string) {
  return fullArchiveUrl + "/tree/main/" + folder(day);
}

export function archiveFileUrl(day: string, extension: "pdf" | "md" | "json") {
  if (!["pdf", "md", "json"].includes(extension)) throw new Error("Invalid archive format.");
  return "https://raw.githubusercontent.com/" + repository + "/main/" + folder(day)
    + "Nervos-Today-" + day + "." + extension;
}

// Legacy ?day= links use the exclusive window end. GitHub paths always use the
// reporting date. Keep the full index available for Analysis and old bookmarks.
export function briefingArchive<T extends IssueWindow>(issues: readonly T[]) {
  const recent = siteArchiveIssues(issues);
  const local = new Map(recent.map(issue => [issue.windowEnd.slice(0, 10), issue]));
  const published = new Map(issues.map(issue => [issue.windowEnd.slice(0, 10), issue.windowStart.slice(0, 10)]));
  const oldest = [...published.keys()].sort()[0];

  function externalDay(routeDay: string) {
    if (local.has(routeDay) || !validDay(routeDay)) return null;
    const day = published.get(routeDay);
    if (day) return day;
    // Once an issue has aged out of the analysis index, reconstruct the prior
    // UTC day. Never invent a missing issue inside the known publication range.
    if (recent.length < siteArchiveLimit || routeDay >= oldest) return null;
    const previous = new Date(Date.parse(routeDay) - 86_400_000).toISOString().slice(0, 10);
    return validDay(previous) ? previous : null;
  }

  function href(routeDay: string) {
    if (local.has(routeDay)) return "/?view=digest&day=" + routeDay;
    const day = externalDay(routeDay);
    return day ? archiveFolderUrl(day) : undefined;
  }
  return { recent, local, externalDay, href };
}
