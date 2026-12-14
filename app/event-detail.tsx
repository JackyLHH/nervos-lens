import type { ReactNode } from "react";
import { getExternalUrl, sourceLabels, type BriefingEvent } from "../lib/briefing";

const detailDate = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "long", day: "numeric",
});

const detailTime = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function EventTime({ at }: { at: string }) {
  const onlyDate = /^\d{4}-\d{2}-\d{2}$/.test(at);
  const date = new Date(onlyDate ? `${at}T00:00:00+08:00` : at);
  if (!Number.isFinite(date.valueOf())) return <span>时间待确认</span>;
  return <time dateTime={at}>{(onlyDate ? detailDate : detailTime).format(date)}</time>;
}

function SourceLink({ url, children }: { url?: string; children: ReactNode }) {
  const href = url && getExternalUrl(url);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
}

function EvidenceList({ items, empty }: { items: BriefingEvent["confirmed"]; empty: string }) {
  if (!items.length) return <p className="event-muted">{empty}</p>;
  return (
    <ul className="evidence-list">
      {items.map((item) => (
        <li key={item.text}>
          <p>{item.text} <SourceLink url={item.sourceUrl}>查看出处</SourceLink></p>
        </li>
      ))}
    </ul>
  );
}

export function EventDetail({ event, onBack }: { event: BriefingEvent; onBack: () => void }) {
  const isActivity = event.kind === "activity";
  const platforms = [...new Set(event.sources.map((source) => source.platform))];
  const timeline = [...event.timeline].sort((first, second) => Date.parse(first.at) - Date.parse(second.at));

  return (
    <article className="event-detail">
      <button className="event-back" type="button" onClick={onBack}>返回今日 Nervos</button>
      <header className="event-heading">
        <div className="event-kicker">
          <span>{event.category}</span>
          <span>更新于 <EventTime at={event.updatedAt} /> · 北京时间</span>
        </div>
        <h1>{event.title}</h1>
        <p>{event.summary}</p>
      </header>

      <div className="event-content">
        <section className="event-timeline" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading">{isActivity ? "讨论时间线" : "事件时间线"}</h2>
          {timeline.length ? (
            <ol>
              {timeline.map((entry) => (
                <li key={`${entry.at}:${entry.text}`}>
                  <EventTime at={entry.at} />
                  <p>{entry.text} <SourceLink url={entry.sourceUrl}>查看出处</SourceLink></p>
                </li>
              ))}
            </ol>
          ) : <p className="event-muted">时间线待补充。</p>}
        </section>

        <div className="event-evidence" aria-label={isActivity ? "收录信息" : "核实状态"}>
          <section className="evidence-card evidence-confirmed" aria-labelledby="confirmed-heading">
            <h2 id="confirmed-heading">{isActivity ? "原文可核对" : "已证实"}</h2>
            <EvidenceList items={event.confirmed} empty="目前没有可独立核实的结论。" />
          </section>
          {!isActivity && <section className="evidence-card evidence-unverified" aria-labelledby="unverified-heading">
            <h2 id="unverified-heading">待核实</h2>
            <EvidenceList items={event.unverified} empty="当前没有待核实事项。" />
          </section>}
        </div>
      </div>

      <section className="event-originals" aria-labelledby="originals-heading">
        <h2 id="originals-heading">{isActivity ? "讨论出处" : "各平台原文"}</h2>
        {platforms.length ? platforms.map((platform) => (
          <section className="original-platform" key={platform} aria-label={sourceLabels[platform]}>
            <h3>{sourceLabels[platform]}</h3>
            <ul>
              {event.sources.filter((source) => source.platform === platform).map((source) => (
                <li key={source.url}><SourceLink url={source.url}>{source.title}</SourceLink></li>
              ))}
            </ul>
          </section>
        )) : <p className="event-muted">暂无可展示的原文。</p>}
      </section>
    </article>
  );
}
