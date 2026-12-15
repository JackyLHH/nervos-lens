import { useMemo, useState } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, topicMetricValue, type Topic } from "../lib/briefing";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";

type TopicListProps = {
  topics: readonly Topic[];
  variant?: "all" | "featured" | "forum" | "other";
  refresh?: number;
  label?: string;
};

const metrics = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  { key: "replyCount", label: "Replies" },
] as const;

type ForumSort = typeof metrics[number]["key"];

const topicIcons = {
  Author: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  Posted: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z M12 6v6l4 2",
  Views: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  Likes: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1 7.8 7.8 7.8-7.8 1-1a5.5 5.5 0 0 0 0-7.8Z",
  Replies: "M21 12a9 9 0 0 1-9 9 8.9 8.9 0 0 1-4-.9L3 21l.9-5a8.9 8.9 0 0 1-.9-4 9 9 0 0 1 18 0Z",
};

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};

function TopicTime({ value, formatter }: { value: string; formatter: Intl.DateTimeFormat }) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? <time dateTime={value}>{formatter.format(time)}</time> : <span>Unknown time</span>;
}

function TopicIconLabel({ label }: { label: keyof typeof topicIcons }) {
  return (
    <dt title={label}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d={topicIcons[label]} />
      </svg>
      <span className="sr-only">{label}</span>
    </dt>
  );
}

export function TopicList({ topics, variant = "all", refresh = 0, label }: TopicListProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const featured = variant === "featured";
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
      <ol className={listClass} aria-label={label} role="list">
        {orderedTopics.map((topic) => {
          const href = getExternalUrl(topic.url);
          const platform = sourceLabels[topic.source];
          const author = topic.author ? `@${topic.author}` : null;

          return (
            <li key={topic.id} className="topic">
              <div className="topic-main">
                {!featured && <span className="topic-source">{platform}{author && ` · ${author}`}</span>}
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="topic-title">{topic.title}</a>
                ) : <span className="topic-title">{topic.title}</span>}
              </div>
              {!featured && (
                <div className="topic-times">
                  <span>Posted <TopicTime value={topic.publishedAt} formatter={timeFormat} /></span>
                  {!all && <span>Updated <TopicTime value={topic.updatedAt} formatter={timeFormat} /></span>}
                </div>
              )}
              {all || featured || forum ? (
                <dl className={featured ? "topic-metrics topic-reading-meta" : "topic-metrics"}>
                  {featured && (
                    <>
                      <div>
                        <dt className="sr-only">Platform</dt>
                        <dd className="topic-reading-platform">{platform}</dd>
                      </div>
                      <div>
                        <TopicIconLabel label="Author" />
                        <dd>{author ?? (
                          <><span aria-hidden="true">—</span><span className="sr-only">Unknown author</span></>
                        )}</dd>
                      </div>
                      <div>
                        <TopicIconLabel label="Posted" />
                        <dd><TopicTime value={topic.publishedAt} formatter={timeFormat} /></dd>
                      </div>
                    </>
                  )}
                  {metrics.map(({ key, label }) => {
                    const value = topicMetricValue(topic, key);
                    return (
                      <div key={key}>
                        {featured ? <TopicIconLabel label={label} /> : <dt>{label}</dt>}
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
