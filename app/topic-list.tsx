import { useMemo, useState } from "react";
import { getExternalUrl, sourceLabels, topicCountFormat, topicMetricValue, type TalkReply, type Topic } from "../lib/briefing";
import { DiscussionSort, type DiscussionSortKey, type MetricColumn } from "./discussion-sort";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";
import { TalkReplyText } from "./talk-reply-text";
import "./talk-replies.css";

type TopicListProps = {
  topics: readonly Topic[];
  emptyMessage: string;
  variant?: "all" | "forum" | "other" | "reddit";
  talkMode?: "active" | "new";
  refresh?: number;
};

const repliesMetric: MetricColumn = { key: "replyCount", label: "Replies" };
const forumMetrics: readonly MetricColumn[] = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  repliesMetric,
];
const forumSortOptions = [
  { key: "lastActivity", label: "Last Activity", title: "Sort by the latest reply or original post, newest first" },
  ...forumMetrics,
] as const;

const participantsDescription = "Unique users who posted or replied, including the topic author";
const redditMetrics: readonly MetricColumn[] = [
  { key: "score", label: "Score", title: "Net score shown on Reddit" },
  repliesMetric,
];

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const forumTimeOptions: Intl.DateTimeFormatOptions = { ...timeOptions, year: "numeric" };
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

function ReplyPreview({ reply, formatter, latest = false }: {
  reply: TalkReply;
  formatter: Intl.DateTimeFormat;
  latest?: boolean;
}) {
  const href = getExternalUrl(reply.url);
  return (
    <div className="talk-reply">
      <div className="talk-reply-byline">
        {latest && <span className="talk-reply-label">Latest reply</span>}
        {reply.author && <span className="talk-reply-author">@{reply.author}</span>}
        {reply.isTopicAuthor && <span className="talk-reply-badge">Author reply</span>}
        <TopicTime value={reply.publishedAt} formatter={formatter} />
      </div>
      <p>
        {reply.summary || <TalkReplyText reply={reply} />}{" "}
        {href && <a href={href} target="_blank" rel="noopener noreferrer" className="talk-reply-link">
          Read reply<span aria-hidden="true"> ↗</span>
          <span className="sr-only"> #{reply.postNumber} on Nervos Talk</span>
        </a>}
      </p>
    </div>
  );
}

function TalkReplies({ replies, formatter }: { replies: readonly TalkReply[]; formatter: Intl.DateTimeFormat }) {
  const count = replies.length - 1;
  return (
    <div className="talk-replies">
      <ReplyPreview key={replies[0].id} reply={replies[0]} formatter={formatter} latest />
      {count > 0 && (
        <details>
          <summary>
            <span className="talk-expand">Show {topicCountFormat.format(count)} earlier {count === 1 ? "reply" : "replies"}</span>
            <span className="talk-collapse">Hide earlier replies</span>
          </summary>
          {replies.slice(1).map(reply => <ReplyPreview key={reply.id} reply={reply} formatter={formatter} />)}
        </details>
      )}
    </div>
  );
}

function lastActivity(topic: Topic) {
  const posted = Date.parse(topic.publishedAt);
  const latest = topic.talkReplies?.[0];
  return latest ? Math.max(posted, Date.parse(latest.publishedAt)) : posted;
}

export function TopicList({ topics, emptyMessage, variant = "all", talkMode = "active", refresh = 0 }: TopicListProps) {
  const all = variant === "all";
  const forum = variant === "forum";
  const reddit = variant === "reddit";
  const timeFormat = useLocalTimeFormatter(forum ? forumTimeOptions : timeOptions);
  const metricColumns = reddit ? redditMetrics : forumMetrics;
  const [sort, setSort] = useState<DiscussionSortKey | "lastActivity">(
    forum && talkMode === "active" ? "lastActivity" : reddit ? "score" : "viewCount",
  );
  const orderedTopics = useMemo(() => {
    if (!forum && !reddit) return topics;
    return [...topics].sort((first, second) => {
      if (sort === "lastActivity") return lastActivity(second) - lastActivity(first);
      if (sort === "publishedAt") return Date.parse(second.publishedAt) - Date.parse(first.publishedAt);
      const firstValue = topicMetricValue(first, sort);
      const secondValue = topicMetricValue(second, sort);
      if (firstValue === null) return secondValue === null ? 0 : 1;
      if (secondValue === null) return -1;
      return secondValue - firstValue;
    });
  }, [topics, forum, reddit, sort]);
  if (!topics.length) return <p className="empty-state" role="status">{emptyMessage}</p>;

  const layout = all ? "combined" : variant;
  const listClass = variant === "other" ? "topic-list" : `topic-list topic-list-${layout}`;

  return (
    <>
      {(forum || reddit) && (
        <DiscussionSort label={reddit ? "Sort Reddit posts" : "Sort Nervos Talk"}
          metrics={forum ? forumSortOptions : metricColumns} value={sort} onChange={setSort} />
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
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="topic-title">{topic.title}</a>
                ) : <span className="topic-title">{topic.title}</span>}
                <div className="discussion-row-meta">
                  <span className="discussion-row-source">{platform}</span>
                  {attribution && <span>{attribution}</span>}
                  <span>{estimated ? "Estimated date" : "Posted"}{" "}
                    <TopicTime value={topic.publishedAt} formatter={dateOnly ? redditDateFormat : timeFormat} dateOnly={dateOnly} />
                  </span>
                  {!isReddit && !all && !forum && <span>Updated <TopicTime value={topic.updatedAt} formatter={timeFormat} /></span>}
                </div>
              </div>
              {showMetrics ? (
                <dl className="discussion-row-metrics">
                  {combinedReddit
                    ? <TopicMetricCell topic={topic} column={repliesMetric} />
                    : metricColumns.map((column) => <TopicMetricCell key={column.key} topic={topic} column={column} />)}
                  {forum && (
                    <div>
                      <dt title={participantsDescription}>
                        <span className="participant-label">Unique participants</span>
                        <span className="participant-short" aria-hidden="true">People</span>
                      </dt>
                      <ForumParticipantCount key={`${topic.updatedAt}/${refresh}`} topicId={topic.id} />
                    </div>
                  )}
                </dl>
              ) : !isReddit && (
                <dl className="discussion-row-metrics"><TopicMetricCell topic={topic} column={repliesMetric} /></dl>
              )}
              {forum && !!topic.talkReplies?.length && (
                <TalkReplies replies={topic.talkReplies} formatter={timeFormat} />
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
