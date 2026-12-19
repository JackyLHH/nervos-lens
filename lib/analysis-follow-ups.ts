import type { forumFollowUps } from "./analysis-activity";
import type { questionHistory } from "./discussion-notes";

export const forumFilters = [
  ["all", "All replies"], ["briefings", "In briefings"], ["authors", "Author replies"],
  ["updates", "Updates"], ["questions", "Questions"],
] as const;
export const watchLabels = { all: "All", open: "Tracking", updated: "Updated", responded: "Replied", resolved: "Resolved" };
export const watchFilters = Object.keys(watchLabels) as (keyof typeof watchLabels)[];

type Selection = { expanded: boolean; choice?: string; q?: string; sort?: string };

export function selectReplies(replies: ReturnType<typeof forumFollowUps>, { expanded, choice, q, sort, replyDate }: Selection & { replyDate?: string }) {
  const selected = forumFilters.find(([key]) => key === choice)?.[0];
  // Highlight citations on the overview, but only carry explicit filters into the report.
  const filter = selected ?? (!expanded && replies.some(r => r.picked) ? "briefings" : "all");
  const query = expanded && q ? q.trim().toLowerCase() : "";
  const oldest = expanded && sort === "oldest";
  const filtered = replies.filter(({ title, reply, picked, kind, date }) => {
    if (expanded && replyDate && date !== replyDate) return false;
    if (filter === "briefings" && !picked) return false;
    if (filter === "authors" && !reply.isTopicAuthor) return false;
    if (filter === "updates" && (kind === "Reply" || kind === "Question")) return false;
    if (filter === "questions" && kind !== "Question") return false;
    return !query || [title, reply.author && "@" + reply.author, reply.summary].some(text => text?.toLowerCase().includes(query));
  });
  if (oldest) filtered.reverse();
  return { filter, oldest, filtered, browseCount: selected ? filtered.length : replies.length };
}

export function selectWatchItems(history: ReturnType<typeof questionHistory>, { expanded, choice, q, sort }: Selection) {
  const filter = watchFilters.find(value => value === choice) ?? "all";
  const query = expanded && q ? q.trim().toLowerCase() : "";
  const oldest = expanded && sort === "oldest";
  // Status counts describe the search results before the status filter is applied.
  const matches = history.filter(({ thread }) => !query || thread.question.toLowerCase().includes(query)
    || thread.updates.some(update => update.stories.some(story => story.detail.toLowerCase().includes(query))));
  const rows = matches.filter(row => filter === "all" || row.status === filter);
  if (oldest) rows.sort((a, b) => b.daysSinceUpdate - a.daysSinceUpdate);
  return { filter, query, oldest, matches, rows };
}
