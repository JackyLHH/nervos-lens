export const discussionSummaryCategories = [
  "Protocol & Infrastructure",
  "Apps & Ecosystem Projects",
  "DAOs & Funding",
  "Community & Events",
  "Security & Incidents",
  "Others",
] as const;

export type DiscussionSummaryCategory = typeof discussionSummaryCategories[number];

export const discussionSummaryHighlightLimit = 8;
export const discussionSummaryArchiveDays = 100;

export function isDiscussionSummaryCategory(value: unknown): value is DiscussionSummaryCategory {
  return discussionSummaryCategories.some((category) => category === value);
}
