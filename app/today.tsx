import { sourceLabels, type Briefing, type BriefingEvent } from "../lib/briefing";
import { choose, type Locale } from "../lib/locale";
import "./today.css";

type TodayOverviewProps = {
  briefing: Briefing;
  locale: Locale;
  loading: boolean;
  isCurrentDay: boolean;
  latestEditorialDay: string | null;
  onOpenEvent: (id: string) => void;
  onOpenFeed: () => void;
  onOpenDigest: (day: string) => void;
};

const dateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "long",
  day: "numeric",
};

const updateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const dateFormats = { zh: new Intl.DateTimeFormat("zh-CN", dateOptions), en: new Intl.DateTimeFormat("en-US", dateOptions) };
const updateFormats = { zh: new Intl.DateTimeFormat("zh-CN", updateOptions), en: new Intl.DateTimeFormat("en-US", updateOptions) };

function EventCard({ event, locale, lead, activity, onOpen }: {
  event: BriefingEvent;
  locale: Locale;
  lead: boolean;
  activity: boolean;
  onOpen: (id: string) => void;
}) {
  const date = new Date(event.updatedAt);
  const platforms = [...new Set(event.sources.map((source) => sourceLabels[source.platform]))];
  const needsVerification = !activity && event.status === "unverified";
  const status = activity ? choose(locale, "已收录", "Collected")
    : needsVerification ? choose(locale, "待核实", "Needs verification")
      : choose(locale, "已核对来源", "Source checked");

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
        {Number.isFinite(date.valueOf()) && (
          <span>{choose(locale, "更新于", "Updated")} <time dateTime={event.updatedAt}>{updateFormats[locale].format(date)}</time></span>
        )}
      </div>
    </article>
  );
}

export function TodayOverview({ briefing, locale, loading, isCurrentDay, latestEditorialDay, onOpenEvent, onOpenFeed, onOpenDigest }: TodayOverviewProps) {
  const date = new Date(`${briefing.day}T12:00:00+08:00`);
  const latestEditorialDate = latestEditorialDay ? new Date(`${latestEditorialDay}T12:00:00+08:00`) : null;
  const editorial = briefing.kind === "editorial";
  const activity = briefing.kind === "activity";
  const hasBriefing = editorial || activity;
  const reading = loading && briefing.kind === "empty";
  const summary = reading ? choose(locale, "正在载入简报。", "Loading the briefing…")
    : hasBriefing ? briefing.summary : choose(locale, "暂无简报。", "No briefing yet.");
  const summaryTitle = activity ? choose(locale, "讨论摘要", "Discussion summary")
    : hasBriefing && !isCurrentDay ? choose(locale, "最近一期简报", "Latest briefing")
      : choose(locale, "今日摘要", "Today’s summary");

  return (
    <div className="today-overview">
      <header className="today-masthead">
        <div>
          <h1>{locale === "zh" ? <>今日 <span>Nervos</span></> : <><span>Nervos</span> Today</>}</h1>
          <p className="today-masthead-description">{choose(locale, "Nervos 生态进展、社区讨论与原文出处。", "Nervos ecosystem updates, community discussions, and original sources.")}</p>
        </div>
        <button type="button" className="today-feed-button" onClick={onOpenFeed}>{choose(locale, "查看平台讨论", "Browse discussions")}</button>
      </header>

      <section className="today-brief" aria-labelledby="today-brief-title" aria-busy={reading}>
        <div className="today-brief-label">
          <h2 id="today-brief-title">{summaryTitle}</h2>
          {hasBriefing && Number.isFinite(date.valueOf()) && (
            <p className="today-brief-date">
              <time dateTime={briefing.day}>{dateFormats[locale].format(date)}</time>
              <span>{choose(locale, "北京时间", "Beijing time")}</span>
            </p>
          )}
        </div>
        <div className="today-brief-copy">
          {hasBriefing && !isCurrentDay && <p className="today-brief-recency">{choose(locale, "今日简报尚未更新。", "Today’s briefing is pending.")}</p>}
          <p className="today-brief-summary" role={reading ? "status" : undefined}>{summary}</p>
          {hasBriefing && briefing.scope && <p className="today-brief-scope">{briefing.scope}</p>}
          {activity && latestEditorialDay && latestEditorialDate && Number.isFinite(latestEditorialDate.valueOf()) && (
            <button className="today-brief-archive" type="button" onClick={() => onOpenDigest(latestEditorialDay)}>
              {choose(locale, `查阅最近一期人工简报（${dateFormats[locale].format(latestEditorialDate)}）`, `Read the latest editorial briefing (${dateFormats[locale].format(latestEditorialDate)})`)}
            </button>
          )}
        </div>
      </section>

      {briefing.events.length > 0 && (
        <section className="today-events" aria-labelledby="today-events-title">
          <header className="today-events-heading">
            <h2 id="today-events-title">{activity ? choose(locale, "活跃讨论", "Active discussions") : choose(locale, "重点事件", "Key developments")}</h2>
          </header>
          <div className="today-event-grid" data-kind={briefing.kind} data-count={briefing.events.length}>
            {briefing.events.map((event, index) => (
              <EventCard
                key={event.id}
                event={event}
                locale={locale}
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
