import type { ReactNode } from "react";
import { getExternalUrl, sourceLabels, type BriefingEvent } from "../lib/briefing";
import { choose, type Locale } from "../lib/locale";

const dateOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric",
};

const timeOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const detailDates = { zh: new Intl.DateTimeFormat("zh-CN", dateOptions), en: new Intl.DateTimeFormat("en-US", dateOptions) };
const detailTimes = { zh: new Intl.DateTimeFormat("zh-CN", timeOptions), en: new Intl.DateTimeFormat("en-US", timeOptions) };

function EventTime({ at, locale }: { at: string; locale: Locale }) {
  const onlyDate = /^\d{4}-\d{2}-\d{2}$/.test(at);
  const date = new Date(onlyDate ? `${at}T00:00:00+08:00` : at);
  if (!Number.isFinite(date.valueOf())) return <span>{choose(locale, "时间待确认", "Time unconfirmed")}</span>;
  return <time dateTime={at}>{(onlyDate ? detailDates[locale] : detailTimes[locale]).format(date)}</time>;
}

function SourceLink({ url, children }: { url?: string; children: ReactNode }) {
  const href = url && getExternalUrl(url);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function EvidenceList({ items, empty, locale }: { items: BriefingEvent["confirmed"]; empty: string; locale: Locale }) {
  if (!items.length) return <p className="event-muted">{empty}</p>;
  return (
    <ul className="evidence-list">
      {items.map((item) => (
        <li key={item.text}>
          <p>{item.text} <SourceLink url={item.sourceUrl}>{choose(locale, "查看出处", "View source")}</SourceLink></p>
        </li>
      ))}
    </ul>
  );
}

export function EventDetail({ event, locale, onBack }: { event: BriefingEvent; locale: Locale; onBack: () => void }) {
  const isActivity = event.kind === "activity";
  const platforms = [...new Set(event.sources.map((source) => source.platform))];
  const timeline = [...event.timeline].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));

  return (
    <article className="event-detail">
      <button className="event-back" type="button" onClick={onBack}>{choose(locale, "返回今日 Nervos", "Back to Nervos Today")}</button>
      <header className="event-heading">
        <div className="event-kicker">
          <span>{event.category}</span>
          <span>{choose(locale, "更新于", "Updated")} <EventTime at={event.updatedAt} locale={locale} /> · {choose(locale, "北京时间", "Beijing time")}</span>
        </div>
        <h1>{event.title}</h1>
        <p>{event.summary}</p>
      </header>

      <div className="event-content">
        <section className="event-timeline" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading">{isActivity ? choose(locale, "讨论时间线", "Discussion timeline") : choose(locale, "事件时间线", "Timeline")}</h2>
          {timeline.length ? (
            <ol>
              {timeline.map((entry) => (
                <li key={`${entry.at}:${entry.text}`}>
                  <EventTime at={entry.at} locale={locale} />
                  <p>{entry.text} <SourceLink url={entry.sourceUrl}>{choose(locale, "查看出处", "View source")}</SourceLink></p>
                </li>
              ))}
            </ol>
          ) : <p className="event-muted">{choose(locale, "时间线待补充。", "Timeline details are pending.")}</p>}
        </section>

        <div className="event-evidence" aria-label={isActivity ? choose(locale, "收录信息", "Collected details") : choose(locale, "核实状态", "Verification status")}>
          <section className="evidence-card evidence-confirmed" aria-labelledby="confirmed-heading">
            <h2 id="confirmed-heading">{isActivity ? choose(locale, "原文可核对", "Details from the original post") : choose(locale, "已证实", "Verified points")}</h2>
            <EvidenceList items={event.confirmed} locale={locale} empty={choose(locale, "目前没有可独立核实的结论。", "No independently verifiable conclusions so far.")} />
          </section>
          {!isActivity && <section className="evidence-card evidence-unverified" aria-labelledby="unverified-heading">
            <h2 id="unverified-heading">{choose(locale, "待核实", "Pending verification")}</h2>
            <EvidenceList items={event.unverified} locale={locale} empty={choose(locale, "当前没有待核实事项。", "No open verification items.")} />
          </section>}
        </div>
      </div>

      <section className="event-originals" aria-labelledby="originals-heading">
        <h2 id="originals-heading">{isActivity ? choose(locale, "讨论出处", "Discussion source") : choose(locale, "各平台原文", "Original sources")}</h2>
        {platforms.length ? platforms.map((platform) => (
          <section className="original-platform" key={platform} aria-label={sourceLabels[platform]}>
            <h3>{sourceLabels[platform]}</h3>
            <ul>
              {event.sources.filter((source) => source.platform === platform).map((source) => (
                <li key={source.url}><SourceLink url={source.url}>{source.title}</SourceLink></li>
              ))}
            </ul>
          </section>
        )) : <p className="event-muted">{choose(locale, "暂无可展示的原文。", "No source links available.")}</p>}
      </section>
    </article>
  );
}
