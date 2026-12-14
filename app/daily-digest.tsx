import { useMemo } from "react";
import { beijingDay, getExternalUrl, sourceLabels, type Briefing, type SourceId, type Topic } from "../lib/briefing";
import { choose, type Locale } from "../lib/locale";
import "./daily-digest.css";

type DailyDigestProps = {
  items: readonly Topic[];
  editorial: Briefing | null;
  locale: Locale;
  now: number | null;
  day: string | null;
  onSelectDay: (day: string) => void;
  onBrowse: () => void;
};

const sources: SourceId[] = ["x", "nervos-talk", "reddit", "telegram"];
const sourceUnits: Record<Locale, Record<SourceId, string>> = {
  zh: { x: "条帖子", reddit: "条讨论", "nervos-talk": "个主题", telegram: "条消息" },
  en: { x: "post", reddit: "discussion", "nervos-talk": "topic", telegram: "message" },
};
const dateOptions: Intl.DateTimeFormatOptions = { timeZone: "Asia/Shanghai", dateStyle: "long" };
const timeOptions: Intl.DateTimeFormatOptions = { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const dateFormats = { zh: new Intl.DateTimeFormat("zh-CN", dateOptions), en: new Intl.DateTimeFormat("en-US", dateOptions) };
const timeFormats = { zh: new Intl.DateTimeFormat("zh-CN", timeOptions), en: new Intl.DateTimeFormat("en-US", timeOptions) };
const previewLimit = 5;

function calendarDate(day: string) {
  return new Date(`${day}T12:00:00+08:00`);
}

function dateLabel(day: string, locale: Locale) {
  return dateFormats[locale].format(calendarDate(day));
}

function sourceUnit(locale: Locale, source: SourceId, count: number) {
  const unit = sourceUnits[locale][source];
  return locale === "en" && count !== 1 ? `${unit}s` : unit;
}

function isCalendarDay(day: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && beijingDay(calendarDate(day).valueOf()) === day;
}

function recordsByDay(items: readonly Topic[], cutoff: number) {
  const grouped = new Map<string, Topic[]>();
  const seen = new Set<string>();
  for (const item of items) {
    const publishedAt = Date.parse(item.publishedAt);
    if (!Number.isFinite(publishedAt) || publishedAt > cutoff) continue;
    const key = `${item.source}/${item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const day = beijingDay(publishedAt);
    const records = grouped.get(day) ?? [];
    records.push(item);
    grouped.set(day, records);
  }
  return grouped;
}

function TopicList({ topics, locale }: { topics: readonly Topic[]; locale: Locale }) {
  return (
    <ul className="digest-topic-list">
      {topics.map((topic) => {
        const url = getExternalUrl(topic.url);
        return (
          <li key={topic.id}>
            <time dateTime={topic.publishedAt}>{timeFormats[locale].format(Date.parse(topic.publishedAt))}</time>
            {url ? <a href={url} target="_blank" rel="noopener noreferrer">{topic.title}</a> : <span>{topic.title}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function DailyDigest({ items, editorial, locale, now, day, onSelectDay, onBrowse }: DailyDigestProps) {
  const today = now === null ? "" : beijingDay(now);
  const editorialDay = editorial?.kind === "editorial" && isCalendarDay(editorial.day) && (!today || editorial.day <= today)
    ? editorial.day : null;
  const archive = useMemo(() => recordsByDay(items, now ?? Infinity), [items, now]);
  const availableDays = Array.from(new Set([...archive.keys(), ...(editorialDay ? [editorialDay] : [])])).sort().reverse();
  const latest = availableDays[0] ?? null;
  const selectedDay = day && isCalendarDay(day) ? day : latest;
  const hasIssue = editorial !== null && selectedDay !== null && selectedDay === editorialDay;
  const dayItems = selectedDay === null ? [] : archive.get(selectedDay) ?? [];
  const groups = sources.map((source) => ({
    source,
    topics: dayItems.filter((item) => item.source === source).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
  }));
  const isUnavailable = selectedDay !== null && !hasIssue && dayItems.length === 0;

  return (
    <div className="digest-page">
      <header className="digest-header">
        <div>
          <h1>{choose(locale, "每日日报", "Daily digest")}</h1>
          <p>{choose(locale, "查阅人工简报和每日收录的生态讨论。", "Browse daily ecosystem discussions and available editorial briefings.")}</p>
        </div>
        <div className="digest-date-controls">
          <label htmlFor="digest-date">{choose(locale, "查阅日期", "Select a date")} <span>{choose(locale, "北京时间", "Beijing time")}</span></label>
          <select id="digest-date" value={selectedDay ?? ""} disabled={availableDays.length === 0} onChange={(event) => onSelectDay(event.target.value)}>
            {selectedDay === null && <option value="">{choose(locale, "暂无可选日期", "No dates available")}</option>}
            {isUnavailable && <option value={selectedDay}>{dateLabel(selectedDay, locale)} · {choose(locale, "暂无存档", "No archive")}</option>}
            {availableDays.map((date) => (
              <option key={date} value={date}>{dateLabel(date, locale)} · {date === editorialDay ? choose(locale, "人工简报", "Editorial briefing") : choose(locale, "讨论记录", "Discussions")}</option>
            ))}
          </select>
          {latest && selectedDay !== latest && (
            <button type="button" onClick={() => onSelectDay(latest)}>{choose(locale, "回到最新", "Back to latest")}</button>
          )}
        </div>
      </header>

      {hasIssue && (
        <section className="digest-issue" aria-labelledby="digest-issue-title">
          <div className="digest-issue-top">
            <h2 id="digest-issue-title">{choose(locale, "人工简报", "Editorial briefing")}</h2>
            <time dateTime={editorial.day}>{dateLabel(editorial.day, locale)}</time>
          </div>
          <p className="digest-issue-summary">{editorial.summary}</p>
          <p className="digest-issue-scope">{editorial.scope}</p>
          <ul className="digest-issue-events">
            {editorial.events.map((event) => (
              <li key={event.id}>
                <h3>{event.title}</h3>
                <p>{event.summary}</p>
                <ul className="digest-issue-links">
                  {event.sources.map((source) => {
                    const url = getExternalUrl(source.url);
                    return url && <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>;
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="digest-coverage" aria-labelledby="digest-coverage-title">
        <div className="digest-section-heading">
          <h2 id="digest-coverage-title">{choose(locale, "讨论收录情况", "Discussion coverage")}</h2>
          {selectedDay && <time dateTime={selectedDay}>{dateLabel(selectedDay, locale)}</time>}
        </div>
        <p className="digest-note">{choose(locale,
          "按原帖发布时间归入北京时间的对应日期。数量来自本站已收录的讨论，平台覆盖以当前可用记录为限。",
          "Posts are grouped by their original publication dates in Beijing time. Counts reflect the records this site has collected.",
        )}</p>
        <dl className="digest-source-counts">
          {groups.map(({ source, topics }) => (
            <div key={source}>
              <dt>{sourceLabels[source]}</dt>
              <dd>{topics.length ? <><strong>{topics.length}</strong> {sourceUnit(locale, source, topics.length)}</> : choose(locale, "暂无收录记录", "No records")}</dd>
            </div>
          ))}
        </dl>
        {selectedDay && selectedDay === today && <p className="digest-note">{choose(locale, "今日尚未结束。", "Today’s records are still accumulating.")}</p>}
      </section>

      {dayItems.length > 0 ? (
        <section className="digest-discussions" aria-labelledby="digest-discussions-title">
          <div className="digest-section-heading">
            <h2 id="digest-discussions-title">{choose(locale, "当日收录", "Discussions for this day")}</h2>
            <button type="button" onClick={onBrowse}>{choose(locale, "查看讨论动态", "Browse discussions")}</button>
          </div>
          <div className="digest-discussion-groups">
            {groups.filter(({ topics }) => topics.length > 0).map(({ source, topics }) => (
              <section key={source} className="digest-discussion-group" aria-labelledby={`digest-source-${source}`}>
                <h3 id={`digest-source-${source}`}>{sourceLabels[source]}</h3>
                <TopicList topics={topics.slice(0, previewLimit)} locale={locale} />
                {topics.length > previewLimit && (
                  <details className="digest-more-topics">
                    <summary>{choose(locale, `查看其余 ${topics.length - previewLimit} 条`, `Show ${topics.length - previewLimit} more`)}</summary>
                    <TopicList topics={topics.slice(previewLimit)} locale={locale} />
                  </details>
                )}
              </section>
            ))}
          </div>
        </section>
      ) : (
        <p className="digest-unavailable" role="status">
          {hasIssue ? choose(locale, "这期保留了人工简报，当前资料里暂无同日讨论记录。", "An editorial briefing is available for this date. There are no collected discussions for the same day yet.") : selectedDay
            ? choose(locale, "这一天暂无可查阅的简报或讨论记录。", "No briefing or discussion records for this date.")
            : choose(locale, "当前暂无可查阅的简报或讨论记录。", "No briefings or discussion records available yet.")}
        </p>
      )}
    </div>
  );
}
