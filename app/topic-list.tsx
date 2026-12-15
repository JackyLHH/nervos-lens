import { getExternalUrl, sourceLabels, topicCountFormat, topicMetricValue, type Topic } from "../lib/briefing";
import { ForumParticipantCount } from "./forum-participant-count";
import { useLocalTimeFormatter } from "./local-time";

type TopicListProps = {
  topics: readonly Topic[];
  variant?: "all" | "forum" | "other";
  refresh?: number;
  onOpenTopic?: (topic: Topic) => void;
  label?: string;
};

const metrics = [
  { key: "viewCount", label: "Views" },
  { key: "likeCount", label: "Likes" },
  { key: "replyCount", label: "Replies" },
] as const;

const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};

function TopicTime({ value, formatter }: { value: string; formatter: Intl.DateTimeFormat }) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? <time dateTime={value}>{formatter.format(time)}</time> : <span>Unknown time</span>;
}

export function TopicList({ topics, variant = "all", refresh = 0, onOpenTopic, label }: TopicListProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const all = variant === "all";
  const forum = variant === "forum";
  const listClass = all ? "topic-list topic-list-combined" : forum ? "topic-list topic-list-forum" : "topic-list";

  return (
    <ol className={listClass} aria-label={label} role="list">
      {topics.map((topic) => {
        const href = getExternalUrl(topic.url);

        return (
          <li key={topic.id} className="topic">
            <div className="topic-main">
              <span className="topic-source">{sourceLabels[topic.source]}{topic.author && ` · @${topic.author}`}</span>
              {onOpenTopic ? (
                <div className="topic-title-actions">
                  <button className="topic-title topic-title-button" type="button" onClick={() => onOpenTopic(topic)}>{topic.title}</button>
                  {href && (
                    <a className="topic-original-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open original for ${topic.title}`}>
                      Original <span aria-hidden="true">↗</span>
                    </a>
                  )}
                </div>
              ) : href ? (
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
  );
}
