export const discussionDayMs = 24 * 60 * 60 * 1000;
export const discussionRetentionDays = 100;

export function isInDiscussionWindow(publishedAt: string, now: number, days = discussionRetentionDays) {
  const age = now - Date.parse(publishedAt);
  return age >= 0 && age <= days * discussionDayMs;
}
