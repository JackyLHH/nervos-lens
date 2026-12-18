import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import discussionSummary from "../data/discussion-summary.json";
import { parseDeveloperActivity } from "../lib/developer-activity";
import { readDiscussionSummaryArchive } from "../lib/discussion-summary";
import Dashboard from "./dashboard";

// Cache only the short public lists. A failed refresh leaves the last good
// rankings in the data cache and never blocks the daily edition.
export const revalidate = 900;
const getActivity = unstable_cache(async () => {
  const response = await fetch("https://pulse.lusocryptolabs.com/api/state", {
    cache: "no-store", signal: AbortSignal.timeout(6000), redirect: "error",
  });
  if (!response.ok) throw new Error(`CKB Pulse returned ${response.status}`);
  return parseDeveloperActivity(await response.json());
}, ["ckb-pulse-activity-v1"], { revalidate });

export default async function Page() {
  const activity = await getActivity().catch(() => {
    console.warn("CKB Pulse activity is unavailable.");
    return null;
  });
  return (
    <Suspense fallback={<main className="workspace"><h1>Nervos Lens</h1></main>}>
      <Dashboard publishedIssues={readDiscussionSummaryArchive(discussionSummary)} activity={activity} />
    </Suspense>
  );
}
