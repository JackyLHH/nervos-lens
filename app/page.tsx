import { Suspense } from "react";
import discussionSummary from "../data/discussion-summary.json";
import { readDiscussionSummaryArchive } from "../lib/discussion-summary";
import Dashboard from "./dashboard";

export default function Page() {
  return (
    <Suspense fallback={<main className="workspace"><h1>Nervos Lens</h1></main>}>
      <Dashboard publishedIssues={readDiscussionSummaryArchive(discussionSummary)} />
    </Suspense>
  );
}
