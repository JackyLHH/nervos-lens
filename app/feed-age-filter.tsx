import { topicCountFormat } from "../lib/briefing";

export const defaultFeedAgeRange = { key: "7d", days: 7, label: "Past 7 days" } as const;

const ageRanges = [
  { key: "24h", days: 1, label: "Past 24h" },
  defaultFeedAgeRange,
  { key: "30d", days: 30, label: "Past 30 days" },
  { key: "60d", days: 60, label: "Past 60 days" },
] as const;

export type FeedAgeRange = typeof ageRanges[number];

export function FeedResultCount({ count, total, noun, partial, replies, messages }: {
  count: number;
  total?: number;
  noun: "discussion" | "post" | "topic" | "daily summary";
  partial?: boolean;
  replies?: number;
  messages?: number;
}) {
  const plural = noun === "daily summary" ? "daily summaries" : noun + "s";
  return (
    <span className="topic-count" role="status" aria-atomic="true">
      {partial ? "Available " : total === undefined ? "Total " : ""}
      <strong>{topicCountFormat.format(count)}</strong>
      {total !== undefined && <> of {topicCountFormat.format(total)}</>}{" "}
      {(total ?? count) === 1 ? noun : plural}
      {replies !== undefined && <> · {topicCountFormat.format(replies)} {replies === 1 ? "reply" : "replies"}</>}
      {messages !== undefined && <> · {topicCountFormat.format(messages)} {messages === 1 ? "message" : "messages"}</>}
    </span>
  );
}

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
