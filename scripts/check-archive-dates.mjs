// Scheduled repair is independent of a new edition being published.
import { readFile } from "node:fs/promises";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";
import { siteArchiveIssues } from "../lib/briefing-archive.ts";

async function needsPublication() {
  if (process.env.GITHUB_EVENT_NAME !== "schedule") return true;
  const { issues } = JSON.parse(await readFile("data/discussion-summary.json", "utf8"));
  const day = 86_400_000;
  const today = Math.floor(Date.now() / day) * day;
  const dates = siteArchiveIssues(issues).map(issue => issue.windowStart.slice(0, 10)).filter(date =>
    Date.parse(date) >= today - discussionSummaryArchiveDays * day && Date.parse(date) < today);
  try {
    const response = await fetch("https://jackylhh.github.io/nervos-lens/editions/archive-index.json",
      { signal: AbortSignal.timeout(12000), redirect: "error" });
    const index = response.ok && await response.json();
    return !index || index.entries.map(entry => entry.day).sort().join() !== dates.sort().join();
  } catch {
    return true;
  }
}
console.log("publish=" + await needsPublication());
