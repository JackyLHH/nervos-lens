import { sourceLabels, type Briefing, type BriefingEvent } from "../lib/briefing";
import "./today.css";

type TodayOverviewProps = {
  briefing: Briefing;
  loading: boolean;
  isCurrentDay: boolean;
  latestEditorialDay: string;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
  onOpenDigest: (day: string) => void;
};

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "long",
  day: "numeric",
});

const updateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function EventCard({ event, lead, activity, onOpen }: {
  event: BriefingEvent;
  lead: boolean;
  activity: boolean;
  onOpen: (id: string) => void;
}) {
  const date = new Date(event.updatedAt);
  const platforms = [...new Set(event.sources.map((source) => sourceLabels[source.platform]))];
  const needsVerification = !activity && event.status === "unverified";
  const status = activity ? "已收录" : needsVerification ? "待核实" : "已核对来源";

  return (
    <article className={lead ? "today-event today-event-lead" : "today-event"}>
      <div className="today-event-kicker">
        {event.category && <span className="today-event-category">{event.category}</span>}
        <span className="today-event-status" data-status={needsVerification ? "unverified" : activity ? "collected" : "sourced"}>
          {status}
        </span>
      </div>
      <h3>
        <button type="button" className="today-event-title" onClick={() => onOpen(event.id)}>
          {event.title}
        </button>
      </h3>
      {!activity && event.summary && <p className="today-event-summary">{event.summary}</p>}
      {lead && event.confirmed.length > 0 && (
        <ul className="today-event-highlights">
          {event.confirmed.slice(0, 2).map((fact) => <li key={fact.text}>{fact.text}</li>)}
        </ul>
      )}
      <div className="today-event-meta">
        {platforms.length > 0 && <span>{platforms.join(" · ")}</span>}
        {Number.isFinite(date.valueOf()) && <span>更新于 <time dateTime={event.updatedAt}>{updateFormat.format(date)}</time></span>}
      </div>
    </article>
  );
}

export function TodayOverview({ briefing, loading, isCurrentDay, latestEditorialDay, onOpenEvent, onOpenFeed, onOpenDigest }: TodayOverviewProps) {
  const date = new Date(`${briefing.day}T12:00:00+08:00`);
  const latestEditorialDate = new Date(`${latestEditorialDay}T12:00:00+08:00`);
  const editorial = briefing.kind === "editorial";
  const activity = briefing.kind === "activity";
  const hasBriefing = editorial || activity;
  const reading = loading && briefing.kind === "empty";
  const summary = reading ? "正在载入简报。" : hasBriefing ? briefing.summary : "暂无简报。";
  const summaryTitle = activity ? "讨论摘要" : hasBriefing && !isCurrentDay ? "最近一期简报" : "今日摘要";

  return (
    <div className="today-overview">
      <header className="today-masthead">
        <div>
          <h1>今日 <span>Nervos</span></h1>
          <p className="today-masthead-description">Nervos 生态进展、社区讨论与原文出处。</p>
        </div>
        <button type="button" className="today-feed-button" onClick={onOpenFeed}>查看平台讨论</button>
      </header>

      <section className="today-brief" aria-labelledby="today-brief-title" aria-busy={reading}>
        <div className="today-brief-label">
          <h2 id="today-brief-title">{summaryTitle}</h2>
          {hasBriefing && Number.isFinite(date.valueOf()) && (
            <p className="today-brief-date">
              <time dateTime={briefing.day}>{dateFormat.format(date)}</time>
              <span>北京时间</span>
            </p>
          )}
        </div>
        <div className="today-brief-copy">
          {hasBriefing && !isCurrentDay && <p className="today-brief-recency">今日简报尚未更新。</p>}
          <p className="today-brief-summary" role={reading ? "status" : undefined}>{summary}</p>
          {hasBriefing && briefing.scope && <p className="today-brief-scope">{briefing.scope}</p>}
          {activity && Number.isFinite(latestEditorialDate.valueOf()) && (
            <button className="today-brief-archive" type="button" onClick={() => onOpenDigest(latestEditorialDay)}>
              查阅最近一期人工简报（{dateFormat.format(latestEditorialDate)}）
            </button>
          )}
        </div>
      </section>

      {briefing.events.length > 0 && (
        <section className="today-events" aria-labelledby="today-events-title">
          <header className="today-events-heading">
            <h2 id="today-events-title">{activity ? "活跃讨论" : "重点事件"}</h2>
          </header>
          <div className="today-event-grid" data-kind={briefing.kind} data-count={briefing.events.length}>
            {briefing.events.map((event, index) => (
              <EventCard
                key={event.id}
                event={event}
                lead={editorial && index === 0}
                activity={activity}
                onOpen={onOpenEvent}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
