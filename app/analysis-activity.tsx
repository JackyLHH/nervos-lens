import { useId, useMemo, useState } from "react";
import { analysisStart, reportingDates, type AnalysisWindow } from "../lib/analysis";
import { activityDays, activitySources, dailyChange, forumFollowUps, type ActivityDay } from "../lib/analysis-activity";
import { sourceLabels, topicCountFormat, type SourceId, type Topic } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { forumFilters, selectReplies } from "../lib/analysis-follow-ups";
import { ReportLink, ReportTools, useAnalysisControls } from "./analysis-navigation";
import { TalkReplyText } from "./talk-reply-text";
import { scrubDays } from "./chart-selection";
import "./analysis-activity.css";
import "./forum-follow-ups.css";

type ActivityProps = {
  issues: readonly PublishedDiscussionSummary[];
  end: string;
  days: AnalysisWindow;
  items: readonly Topic[];
  available: readonly SourceId[];
  loading: boolean;
  partialTelegram?: readonly string[];
};

const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const changeLabel = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
const count = (n: number | null) => n === null ? "—" : topicCountFormat.format(n);
const stamp = (date: string) => shortDate.format(Date.parse(date));
const units = { x: "posts", "nervos-talk": "topics & replies", reddit: "threads", telegram: "messages" };

type Series = {
  name: string; color: SourceId; values: (number | null)[]; bars?: boolean;
};

const center = (index: number, length: number) => (index + .5) * 100 / length;

// A new path begins after each missing value and whenever the Telegram
// sample changes. Isolated observations are still visible as points.
function curve(s: Series, days: ActivityDay[], max: number) {
  return s.values.map((value, i) => {
    if (value === null) return "";
    const join = i > 0 && s.values[i - 1] !== null && !(s.color === "telegram" && days[i].date === analysisStart);
    return (join ? "L" : "M") + center(i, days.length) + " " + (100 - 100 * value / max);
  }).join(" ");
}

function DailyPlot({ rows, series, selected, select, label }: {
  rows: ActivityDay[]; series: Series[]; selected: string; select: (date: string) => void; label: string;
}) {
  const group = useId();
  const peak = Math.max(1, ...series.flatMap(s => s.values.map(n => n ?? 0)));
  const scale = 10 ** Math.max(0, Math.floor(Math.log10(peak / 4)));
  const step = Math.ceil(peak / (scale * 4)) * scale;
  const length = rows.length;
  const max = step * 4;
  const breakAt = series.some(s => s.color === "telegram") ? rows.findIndex(d => d.date === analysisStart) : -1;
  return (
    <div className="activity-plot" role="radiogroup" aria-label={label}>
      {[4, 3, 2, 1, 0].map(i => <div key={i} className="activity-rule" style={{ bottom: i * 25 + "%" }} aria-hidden="true">
        <span>{count(step * i)}</span>
      </div>)}
      {breakAt > 0 && <span className="activity-break" aria-hidden="true" style={{ left: breakAt * 100 / length + "%" }} />}
      {series.map(s => <div key={s.name} className="activity-series" data-color={s.color} data-bars={s.bars} aria-hidden="true">
        {!s.bars && <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={curve(s, rows, max)} stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round" />
        </svg>}
        {s.values.map((v, i) => v === null ? null : <i key={i}
          className={s.bars ? "activity-bar" : "activity-dot"} data-current={selected === rows[i].date}
          style={{ left: center(i, length) + "%", ...(s.bars
            ? { height: v * 100 / max + "%", width: 58 / length + "%" }
            : { bottom: v * 100 / max + "%" }) }} />)}
      </div>)}
      <div className="activity-hit" onPointerMove={scrubDays(rows, select)}>
        {rows.map(({ date }, i) => {
          const desc = [formatBriefingDate(date), ...series.map(s => s.name + " " + (s.values[i] ?? "unavailable"))].join(" · ");
          return <input key={date} type="radio" name={group} checked={date === selected} value={date}
            onChange={() => select(date)} aria-label={desc} title={desc} />;
        })}
      </div>
      <div className="activity-axis" aria-hidden="true">
        {rows.map(({ date }, i) => (i === 0 || i === length - 1 || i === Math.floor(length / 2) ||
          (i === Math.floor(length / 4) || i === Math.floor(3 * length / 4))) &&
          <time key={date} dateTime={date} style={{ left: center(i, length) + "%" }}>{stamp(date)}</time>)}
      </div>
    </div>
  );
}

export function DiscussionActivity({ end, days, items, available, loading, partialTelegram = [], issues }: ActivityProps) {
  const rows = useMemo(() => activityDays(items, telegramSummaries, end, days, issues), [items, end, days, issues]);
  const [selected, select] = useState("");
  const [hidden, hide] = useState<SourceId[]>([]);
  const day = rows.find(d => d.date === selected) ?? rows[rows.length - 1];
  const i = rows.indexOf(day);
  const series = activitySources.filter(id => !hidden.includes(id)).map(id => ({
    color: id, name: sourceLabels[id], values: rows.map(d => d.counts[id]),
  }));
  const usesFeed = (row: ActivityDay, id: SourceId) => id !== "telegram" &&
    (!row.snapshot || (id === "reddit" && row.snapshot.reddit === null));
  const partial = (id: SourceId) => {
    if (id === "telegram") return partialTelegram.includes(day.date);
    if (usesFeed(day, id)) return !available.includes(id) || i === 0;
    return (id === "nervos-talk" && day.snapshot?.repliesPartial) || (id === "reddit" && day.snapshot?.redditPartial);
  };
  const showBreak = !hidden.includes("telegram") && rows[0].date < analysisStart && end >= analysisStart;
  return (
    <section className="analysis-panel discussion-activity">
      <div className="analysis-heading">
        <h2>Discussion Activity</h2>
        <time dateTime={day.date} aria-live="polite">{formatBriefingDate(day.date)}</time>
      </div>
      <div className="activity-legend" role="group" aria-label="Sources shown on the chart" aria-live="polite" aria-busy={loading}>
        {activitySources.map(id => {
          const value = day.counts[id];
          const delta = partial(id) || (i === 1 && usesFeed(rows[0], id)) ? null : dailyChange(day, rows[i - 1], id, analysisStart, partialTelegram);
          const checked = !hidden.includes(id);
          return (
            <label key={id} data-color={id} data-checked={checked}>
              <span><input type="checkbox" checked={checked} onChange={() =>
                hide(checked ? [...hidden, id] : hidden.filter(s => s !== id))} />{sourceLabels[id]}</span>
              <strong>{count(value)}</strong>
              {loading && usesFeed(day, id) ? <small>Loading…</small>
                : value === null ? <small>{partial(id) ? "Unavailable" : "No data"}</small>
                : partial(id) ? <small>Partial</small>
                : id === "reddit" && day.estimated ? <small>Est. date</small>
                : delta !== null && <small>{changeLabel.format(delta)}</small>}
              <em>{id === "nervos-talk" && value !== null
                ? day.topics + (day.topics === 1 ? " topic · " : " topics · ") + day.replies + (day.replies === 1 ? " reply" : " replies") : units[id]}</em>
            </label>
          );
        })}
      </div>
      {!series.length ? <p className="activity-note">No sources selected. <button type="button" onClick={() => hide([])}>Show all sources</button></p>
        : <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily discussion counts" />}
      <p className="activity-note">Percentages compare counts with the previous UTC day. Gaps indicate missing records.
        {showBreak && " Telegram switched to three groups on " + stamp(analysisStart) + "."}
        {!rows[0].snapshot && " The oldest day may be partial."}</p>
    </section>
  );
}

export function CommunityParticipation({ end, days, partialTelegram = [] }: Pick<ActivityProps, "end" | "days" | "partialTelegram">) {
  const rows = useMemo(() => activityDays([], telegramSummaries, end, days), [end, days]);
  const [selected, select] = useState("");
  const day = rows.find(d => d.date === selected) ?? rows[rows.length - 1];
  const { participants, counts: { telegram: messages } } = day;
  const series: Series[] = [
    { name: "Messages", color: "telegram", values: rows.map(d => d.counts.telegram), bars: true },
    { name: "Distinct users", color: "telegram", values: rows.map(d => d.participants) },
  ];
  return (
    <section className="analysis-panel community-participation">
      <div className="analysis-heading">
        <h2>Community Participation</h2>
        <time dateTime={day.date} aria-live="polite">{formatBriefingDate(day.date)}</time>
      </div>
      <dl className="activity-stats" aria-live="polite" aria-atomic="true">
        <div><dt data-color="telegram">Messages</dt><dd>{count(messages)}</dd></div>
        <div><dt data-color="nervos-talk">Distinct users</dt><dd>{count(participants)}</dd></div>
        <div><dt>Messages per user</dt><dd>{messages !== null && participants ? (messages / participants).toFixed(2) : "—"}</dd></div>
      </dl>
      <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily Telegram participation" />
      <p className="activity-note" aria-live="polite">Telegram · {messages === null ? "No summary for this day." : partialTelegram.includes(day.date)
        ? "Partial coverage." : "Each sender counts once per UTC day."}
        {rows[0].date < analysisStart && end >= analysisStart && " The dashed line marks the switch to three groups on " + stamp(analysisStart) + "."}</p>
      <ReportLink report="daily" metric="telegram">Compare daily participation</ReportLink>
    </section>
  );
}

const replyClock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export function ForumFollowUps({ end, days, items, available, loading, issues, expanded = false }: ActivityProps & {
  expanded?: boolean;
}) {
  const replies = useMemo(() => forumFollowUps(items, end, days, issues), [items, end, days, issues]);
  const { get, set } = useAnalysisControls();
  const dates = reportingDates(end, days).reverse();
  const replyDate = dates.includes(get("replyDate")) ? get("replyDate") : "";
  const { filter, oldest, filtered, browseCount } = selectReplies(replies, {
    expanded, replyDate, choice: get("forumFilter"), q: get("q"), sort: get("sort"),
  });
  const visible = expanded ? filtered : filtered.slice(0, 3);
  const loaded = available.includes("nervos-talk");
  const topics = new Set(replies.map(r => r.id));
  const authors = replies.filter(r => r.reply.isTopicAuthor);
  const selector = (
    <select className="activity-filter" value={filter} aria-label="Filter forum replies"
      onChange={event => set({ forumFilter: event.target.value })}>
      {forumFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
  return (
    <section className="analysis-panel forum-follow-ups" data-expanded={expanded} aria-label="Forum follow-ups">
      {!expanded && <div className="analysis-heading">
        <h2>Forum Follow-ups</h2>
        {selector}
      </div>}
      {loading && !replies.length ? <p className="activity-note">Loading Nervos Talk…</p>
        : !loaded && !replies.length ? <p className="activity-note">Nervos Talk replies are unavailable.</p>
        : <>
          <dl className="activity-stats" aria-label="All follow-ups in the reporting period">
            <div><dt>Older topics</dt><dd>{count(topics.size)}</dd></div>
            <div><dt>Replies</dt><dd>{count(replies.length)}</dd></div>
            <div><dt>Author replies</dt><dd>{count(authors.length)}</dd></div>
          </dl>
          <p className="activity-note">{!loaded && "Partial coverage. "}Totals include all replies to topics opened on an earlier UTC day.
            {expanded && " Select a reply to read the original on Nervos Talk."}</p>
          {expanded && <ReportTools placeholder="Search replies, topics or authors" noun="replies"
            count={filtered.length} total={replies.length} active={!!replyDate || oldest || filter !== "all"}
            onReset={() => set({ forumFilter: "", replyDate: "", q: "", sort: "" })}>
            {selector}
            <select aria-label="Reply date in UTC" value={replyDate} onChange={e => set({ replyDate: e.target.value })}>
              <option value="">All dates (UTC)</option>
              {dates.map(date => <option key={date} value={date}>{formatBriefingDate(date)}</option>)}
            </select>
            <select aria-label="Sort forum replies" value={oldest ? "oldest" : ""}
              onChange={event => set({ sort: event.target.value })}>
              <option value="">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </ReportTools>}
          {visible.length ? <ul role="list" className="activity-replies">
            {visible.map(({ title, date, reply, kind, picked }) =>
              <li key={reply.id}>
                <a href={reply.url} target="_blank" rel="noopener noreferrer">
                  <span className="forum-byline">
                    <time dateTime={reply.publishedAt}>{expanded
                      ? formatBriefingDate(date) + " · " + replyClock.format(Date.parse(reply.publishedAt)) + " UTC"
                      : stamp(date)}</time>
                    {reply.author && <b>@{reply.author}</b>}
                    {reply.isTopicAuthor && <b>Topic author</b>}
                    {kind !== "Reply" && <b>{kind}</b>}
                    {expanded && picked && <b>In briefings</b>}
                  </span>
                  <div>
                    <strong>{title} <span aria-hidden="true">↗</span></strong>
                    <p>{reply.summary || <TalkReplyText reply={reply} />}</p>
                    <span className="sr-only">Read reply #{reply.postNumber} on Nervos Talk (opens in a new tab)</span>
                  </div>
                </a>
              </li>)}
          </ul> : <p className="activity-note">No matching replies in this period.</p>}
          {!expanded && replies.length > 0 && <footer className="forum-footer">
            {filtered.length > 0
              ? <span role="status">Showing {visible.length} of {count(filtered.length)}{filter === "briefings" && " cited in briefings"}</span>
              : <button type="button" onClick={() => set({ forumFilter: "all" })}>Show all replies</button>}
            {!!browseCount && <ReportLink report="forum">
              {browseCount === 1 ? "View reply list"
                : "Browse all " + count(browseCount) + (browseCount < replies.length ? " matches" : " replies")}
            </ReportLink>}
          </footer>}
        </>}
    </section>
  );
}
