import { useMemo, useState } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, topicMetricValue, type Topic, type TopicMetric } from "../lib/briefing";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";

type TopicListProps = {
  topics: readonly Topic[];
  variant?: "all" | "forum" | "other" | "reddit";
  refresh?: number;
};

type MetricColumn = { key: TopicMetric; label: string; title?: string };

const repliesMetric: MetricColumn = { key: "replyCount", label: "Replies" };
const forumMetrics: readonly MetricColumn[] = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  repliesMetric,
];

const participantsDescription = "Unique users who posted or replied, including the topic author";
const redditMetrics: readonly MetricColumn[] = [
  { key: "score", label: "Score", title: "Net score shown on Reddit" },
  repliesMetric,
];

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const redditDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
});

function TopicTime({ value, formatter, dateOnly = false }: {
  value: string;
  formatter: Intl.DateTimeFormat;
  dateOnly?: boolean;
}) {
  const time = Date.parse(value);
  return Number.isFinite(time)
    ? <time dateTime={dateOnly ? value.slice(0, 10) : value}>{formatter.format(time)}</time>
    : <span>{dateOnly ? "Unknown date" : "Unknown time"}</span>;
}

function TopicMetricCell({ topic, column }: { topic: Topic; column: MetricColumn }) {
  const value = topicMetricValue(topic, column.key);
  return (
    <div>
      <dt title={column.title}>{column.label}</dt>
      <dd>{value === null ? (
        <><span aria-hidden="true">—</span><span className="sr-only">Not collected</span></>
      ) : topicCountFormat.format(value)}</dd>
    </div>
  );
}

export function TopicList({ topics, variant = "all", refresh = 0 }: TopicListProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const all = variant === "all";
  const forum = variant === "forum";
  const reddit = variant === "reddit";
  const metricColumns = reddit ? redditMetrics : forumMetrics;
  const [metricSort, setMetricSort] = useState<TopicMetric | null>(reddit ? "score" : null);
  const orderedTopics = useMemo(() => {
    if ((!forum && !reddit) || metricSort === null) return topics;
    return [...topics].sort((first, second) => {
      const firstValue = topicMetricValue(first, metricSort);
      const secondValue = topicMetricValue(second, metricSort);
      if (firstValue === null) return secondValue === null ? 0 : 1;
      if (secondValue === null) return -1;
      return secondValue - firstValue;
    });
  }, [topics, forum, reddit, metricSort]);
  const layout = all ? "combined" : variant;
  const listClass = variant === "other" ? "topic-list" : `topic-list topic-list-${layout}`;

  return (
    <>
      {(forum || reddit) && (
        <div className={reddit ? "topic-columns topic-forum-columns topic-reddit-columns" : "topic-columns topic-forum-columns"}>
          <span>Topic</span>
          <span>{reddit ? "Date" : "Activity"}</span>
          <div className="topic-metrics topic-forum-sort" role="group" aria-label={reddit ? "Sort Reddit posts" : "Sort Nervos Talk topics"}>
            {metricColumns.map(({ key, label, title }) => (
              <button type="button" className="metric-sort-button" aria-pressed={metricSort === key}
                key={key} title={title} onClick={() => setMetricSort(key)}>
                {label}{metricSort === key && <span aria-hidden="true"> ↓</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      <ol className={listClass} role="list">
        {orderedTopics.map((topic) => {
          const href = getExternalUrl(topic.url);
          const platform = sourceLabels[topic.source];
          const author = topic.author ? `@${topic.author}` : null;
          const isReddit = topic.source === "reddit";
          const attribution = isReddit && topic.subreddit ? `r/${topic.subreddit}` : author;
          const dateOnly = isReddit && topic.publishedAtPrecision !== "time";
          const estimated = isReddit && topic.publishedAtEstimated !== false;
          const combinedReddit = all && isReddit;
          const showMetrics = all || reddit || (forum && !isReddit);

          return (
            <li key={topic.id} className="topic">
              <div className="topic-main">
                <span className="topic-source">{platform}{attribution && ` · ${attribution}`}</span>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="topic-title">{topic.title}</a>
                ) : <span className="topic-title">{topic.title}</span>}
              </div>
              <div className="topic-times">
                <span>{estimated ? "Estimated date" : "Posted"}{" "}
                  <TopicTime value={topic.publishedAt} formatter={dateOnly ? redditDateFormat : timeFormat} dateOnly={dateOnly} />
                </span>
                {!isReddit && !all && <span>Updated <TopicTime value={topic.updatedAt} formatter={timeFormat} /></span>}
              </div>
              {showMetrics ? (
                <dl className={combinedReddit ? "topic-metrics topic-metrics-replies-only" : "topic-metrics"}>
                  {combinedReddit
                    ? <TopicMetricCell topic={topic} column={repliesMetric} />
                    : metricColumns.map((column) => <TopicMetricCell key={column.key} topic={topic} column={column} />)}
                  {forum && (
                    <div>
                      <dt title={participantsDescription}>Unique participants</dt>
                      <ForumParticipantCount key={`${topic.updatedAt}/${refresh}`} topicId={topic.id} />
                    </div>
                  )}
                </dl>
              ) : !isReddit && (
                <div className="topic-replies">
                  <span className="reply-label">Replies </span>{topic.replyCount ?? "—"}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
