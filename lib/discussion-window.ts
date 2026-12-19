export const discussionDayMs = 24 * 60 * 60 * 1000;
// Rolling age for source posts and replies, independent of calendar-day
// analysis and the number of published editions in the website archive.
export const discussionRetentionDays = 60;

export function isInDiscussionWindow(publishedAt: string, now: number, days = discussionRetentionDays) {
  const age = now - Date.parse(publishedAt);
  return age >= 0 && age <= days * discussionDayMs;
}
