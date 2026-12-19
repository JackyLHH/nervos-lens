const requiredSources = ["x", "nervos-talk"] as const;
type DiscussionSummarySource = typeof requiredSources[number] | "reddit";

// Only aggregate figures may accompany an edition. No receipt, post, or author data.
export type DailyActivity = {
  x: number;
  topics: number;
  replies: number;
  repliesPartial: boolean;
  reddit: number | null;
  redditPartial: boolean;
  redditEstimated: boolean;
};

export function isDailyActivity(value: unknown): value is DailyActivity {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 7) return false;
  const row = value as Record<string, unknown>;
  const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return count(row.x) && count(row.topics) && count(row.replies) && typeof row.repliesPartial === "boolean"
    && typeof row.redditPartial === "boolean" && typeof row.redditEstimated === "boolean"
    && (row.reddit === null ? !row.redditPartial && !row.redditEstimated : count(row.reddit));
}

export const redditDiscussionUrl = /^https:\/\/www\.reddit\.com\/r\/(?<subreddit>\w{2,21})\/comments\/(?<id>[a-z0-9]{1,13})\/$/;

export function readDiscussionSummarySources(value: unknown): DiscussionSummarySource[] | null {
  if (!Array.isArray(value) || !requiredSources.every((source) => value.includes(source))) return null;
  if (value.length === requiredSources.length) return [...requiredSources];
  if (value.length === requiredSources.length + 1 && value.includes("reddit")) return [...requiredSources, "reddit"];
  return null;
}
