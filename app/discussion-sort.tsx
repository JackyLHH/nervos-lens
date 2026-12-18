import type { TopicMetric } from "../lib/briefing";

type SortOption<Key extends string> = { key: Key; label: string; title?: string };
export type MetricColumn = SortOption<TopicMetric>;
export type DiscussionSortKey = TopicMetric | "publishedAt";

const dateOption = { key: "publishedAt", label: "Date", title: "Sort by date posted, newest first" } as const;

export function DiscussionSort<Key extends string>({ label, metrics, value, onChange }: {
  label: string;
  metrics: readonly SortOption<Key>[];
  value: Key | "publishedAt";
  onChange: (key: Key | "publishedAt") => void;
}) {
  return (
    <div className="discussion-results-sort">
      <span>Sort by</span>
      <div className="discussion-sort-options" role="group" aria-label={label}>
        {[...metrics, dateOption].map(({ key, label, title }) => (
          <button key={key} type="button" className="metric-sort-button"
            title={title ?? `Sort by ${label.toLowerCase()}, highest first`}
            aria-pressed={value === key} onClick={() => onChange(key)}>
            {label}{value === key && <span aria-hidden="true"> ↓</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
