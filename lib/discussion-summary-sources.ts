const requiredSources = ["x", "nervos-talk"] as const;
type DiscussionSummarySource = typeof requiredSources[number] | "reddit";

export const redditDiscussionUrl = /^https:\/\/www\.reddit\.com\/r\/(?<subreddit>\w{2,21})\/comments\/(?<id>[a-z0-9]{1,13})\/$/;

export function readDiscussionSummarySources(value: unknown): DiscussionSummarySource[] | null {
  if (!Array.isArray(value) || !requiredSources.every((source) => value.includes(source))) return null;
  if (value.length === requiredSources.length) return [...requiredSources];
  if (value.length === requiredSources.length + 1 && value.includes("reddit")) return [...requiredSources, "reddit"];
  return null;
}
