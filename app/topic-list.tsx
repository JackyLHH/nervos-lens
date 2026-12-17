import { useMemo, useState } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, topicMetricValue, type Topic } from "../lib/briefing";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";

type TopicListProps = {
  topics: readonly Topic[];
  variant?: "all" | "forum" | "other";
  refresh?: number;
};

const metrics = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  { key: "replyCount", label: "Replies" },
] as const;

type ForumSort = typeof metrics[number]["key"];

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};

function TopicTime({ value, formatter }: { value: string; formatter: Intl.DateTimeFormat }) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? <time dateTime={value}>{formatter.format(time)}</time> : <span>Unknown time</span>;
}

export function TopicList({ topics, variant = "all", refresh = 0 }: TopicListProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const all = variant === "all";
  const forum = variant === "forum";
  const [forumSort, setForumSort] = useState<ForumSort | null>(null);
  const orderedTopics = useMemo(() => {
    if (!forum || forumSort === null) return topics;
    return [...topics].sort((first, second) =>
      (topicMetricValue(second, forumSort) ?? -1) - (topicMetricValue(first, forumSort) ?? -1),
    );
  }, [topics, forum, forumSort]);
  const layout = all ? "combined" : variant;
  const listClass = variant === "other" ? "topic-list" : `topic-list topic-list-${layout}`;

  return (
    <>
      {forum && (
        <div className="topic-columns topic-forum-columns">
          <span>Topic</span>
          <span>Activity</span>
          <div className="topic-metrics topic-forum-sort" role="group" aria-label="Sort Nervos Talk topics">
            {metrics.map(({ key, label }) => (
              <button type="button" className="metric-sort-button" aria-pressed={forumSort === key}
                key={key} onClick={() => setForumSort(key)}>
                {label}{forumSort === key && <span aria-hidden="true"> ↓</span>}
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

          return (
            <li key={topic.id} className="topic">
              <div className="topic-main">
                <span className="topic-source">{platform}{author && ` · ${author}`}</span>
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="topic-title">{topic.title}</a>
                ) : <span className="topic-title">{topic.title}</span>}
              </div>
              <div className="topic-times">
                <span>Posted <TopicTime value={topic.publishedAt} formatter={timeFormat} /></span>
                {!all && <span>Updated <TopicTime value={topic.updatedAt} formatter={timeFormat} /></span>}
              </div>
              {all || forum ? (
                <dl className="topic-metrics">
                  {metrics.map(({ key, label }) => {
                    const value = topicMetricValue(topic, key);
                    return (
                      <div key={key}>
                        <dt>{label}</dt>
                        <dd>{value === null ? (
                          <><span aria-hidden="true">—</span><span className="sr-only">Not collected</span></>
                        ) : topicCountFormat.format(value)}</dd>
                      </div>
                    );
                  })}
                  {forum && (
                    <div>
                      <dt title="Unique users who posted or replied, including the topic author">Unique participants</dt>
                      <ForumParticipantCount key={`${topic.updatedAt}/${refresh}`} topicId={topic.id} />
                    </div>
                  )}
                </dl>
              ) : (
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
