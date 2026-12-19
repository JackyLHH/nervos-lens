import { Suspense } from "react";
import { unstable_cache } from "next/cache";
import discussionSummary from "../data/discussion-summary.json";
import { fetchDeveloperActivity } from "../lib/developer-activity";
import { readDiscussionSummaryArchive } from "../lib/discussion-summary";
import Dashboard from "./dashboard";
import { LensMark } from "./press-tools";

// Cache only the short public lists. A failed refresh leaves the last good
// rankings in the data cache and never blocks the daily edition.
export const revalidate = 900;
const getActivity = unstable_cache(fetchDeveloperActivity, ["ckb-pulse-activity-v3"], { revalidate });

export default async function Page() {
  const activity = await getActivity().catch(() => {
    console.warn("CKB Pulse activity is unavailable.");
    return null;
  });
  return (
    <Suspense fallback={
      <main className="opening-page" role="status">
        <title>Nervos Lens</title>
        <LensMark /> <span>Loading Nervos Lens…</span>
      </main>
    }>
      <Dashboard publishedIssues={readDiscussionSummaryArchive(discussionSummary)} activity={activity} />
    </Suspense>
  );
}
