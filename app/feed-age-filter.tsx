import { discussionRetentionDays } from "../lib/discussion-window";

const ageRanges = [
  { key: "24h", days: 1, label: "Past 24h" },
  { key: "7d", days: 7, label: "Past 7 days" },
  { key: "30d", days: discussionRetentionDays, label: `Past ${discussionRetentionDays} days` },
] as const;

export type FeedAgeRange = typeof ageRanges[number];
export const defaultFeedAgeRange: FeedAgeRange = ageRanges[1];
export const past24HoursFeedAgeRange: FeedAgeRange = ageRanges[0];

export function FeedAgeFilter({ label, range, onChange }: {
  label: string;
  range: FeedAgeRange;
  onChange: (range: FeedAgeRange) => void;
}) {
  return (
    <div className="feed-age-ranges" role="group" aria-label={label}>
      {ageRanges.map((option) => (
        <button type="button" key={option.key} aria-pressed={range.key === option.key} onClick={() => onChange(option)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
