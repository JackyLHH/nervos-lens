import { ShareButton, useSharePanel } from "./analysis-share";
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
import { plotScale, recordedWindow, sumVisible } from "../lib/activity-plot";
import { AnalysisHelp } from "./analysis-help";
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

function DailyPlot({ rows, series, selected, select, label, stacked = false }: {
  rows: ActivityDay[]; series: Series[]; selected: string; select: (date: string) => void; label: string; stacked?: boolean;
}) {
  const group = useId();
  const [hover, setHover] = useState<number | null>(null);
  const sums = rows.map((_, i) => sumVisible(series.map(s => s.values[i])));
  const { step, max } = plotScale(Math.max(1, ...(stacked ? sums.map(n => n ?? 0)
    : series.flatMap(s => s.values.map(n => n ?? 0)))));
  const length = rows.length;
  const breakAt = series.some(s => s.color === "telegram") ? rows.findIndex(d => d.date === analysisStart) : -1;
  const hoverDay = hover !== null && rows[hover] ? hover : null;
  const ticks = new Set(Array.from({ length: Math.min(5, length) }, (_, i) =>
    Math.round(i * (length - 1) / Math.max(1, Math.min(4, length - 1)))));
  const drag = scrubDays(rows, select);
  return (
    <div className="activity-plot" role="radiogroup" aria-label={label}>
      {[4, 3, 2, 1, 0].map(i => <div key={i} className="activity-rule" style={{ bottom: i * 25 + "%" }} aria-hidden="true">
        <span>{count(step * i)}</span>
      </div>)}
      {breakAt > 0 && <span className="activity-break" data-left={breakAt * 2 >= length}
        style={{ left: breakAt * 100 / length + "%" }}>
        <span>Telegram · 3 groups</span>
      </span>}
      {stacked ? <div className="activity-stacks" aria-hidden="true">
        {rows.map(({ date }, i) => <div key={date} data-current={date === selected} data-missing={sums[i] === null}>
          {series.map(({ color, values }) => values[i] ? <i key={color} data-color={color}
            style={{ height: (values[i]! * 100 / max) + "%" }} /> : null)}
        </div>)}
      </div> : series.map(s => <div key={s.name} className="activity-series" data-color={s.color} data-bars={s.bars} aria-hidden="true">
        {!s.bars && <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path d={curve(s, rows, max)} stroke="var(--surface)" strokeWidth="4.5" vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round" />
          <path d={curve(s, rows, max)} stroke="currentColor" strokeWidth="2.25" vectorEffect="non-scaling-stroke" fill="none" strokeLinejoin="round" />
        </svg>}
        {s.values.map((v, i) => v === null ? null : <i key={i}
          className={s.bars ? "activity-bar" : "activity-dot"} data-current={selected === rows[i].date}
          style={{ left: center(i, length) + "%", ...(s.bars
            ? { height: v * 100 / max + "%", width: Math.min(10, 62 / length) + "%" }
            : { bottom: v * 100 / max + "%" }) }} />)}
      </div>)}
      <div className="activity-hit" onPointerMove={e => {
        drag(e);
        if (e.pointerType !== "mouse") return;
        const { left, width } = e.currentTarget.getBoundingClientRect();
        setHover(Math.floor((e.clientX - left) / width * length));
      }} onPointerLeave={() => setHover(null)} onKeyDown={() => setHover(null)}>
        {rows.map(({ date }, i) => {
          const desc = [formatBriefingDate(date), ...series.map(s => s.name + " " + (s.values[i] ?? "unavailable"))].join(" · ");
          return <input key={date} type="radio" name={group} checked={date === selected} value={date}
            onChange={() => select(date)} aria-label={desc} />;
        })}
      </div>
      {stacked && rows.map(({ date }, i) => date === selected &&
        <span key={date} className="selected-day-marker" aria-hidden="true" style={{ left: center(i, length) + "%" }} />)}
      {hoverDay !== null && <div className="activity-tip" aria-hidden="true"
        style={{ [hoverDay < length / 2 ? "left" : "right"]:
          "min(" + (Math.min(hoverDay + 1, length - hoverDay) * 100 / length) + "% + .5rem, 100% - 11.2rem)" }}>
        <b>{formatBriefingDate(rows[hoverDay].date)}</b>
        {stacked && series.length > 1 && <div>Recorded total<strong>{count(sums[hoverDay])}</strong></div>}
        {series.map(s => <div key={s.name} data-color={s.color} data-bars={s.bars}>
          <i />{s.name}<strong>{count(s.values[hoverDay])}</strong>
        </div>)}
        {stacked && series.some(s => s.color === "nervos-talk" && s.values[hoverDay] != null) &&
          <small>Talk · {rows[hoverDay].topics} {rows[hoverDay].topics === 1 ? "topic" : "topics"} · {rows[hoverDay].replies} {rows[hoverDay].replies === 1 ? "reply" : "replies"}</small>}
      </div>}
      <div className="activity-axis" aria-hidden="true">
        {rows.map(({ date }, i) => ticks.has(i) &&
          <time key={date} dateTime={date} style={{ left: center(i, length) + "%" }}>{stamp(date)}</time>)}
      </div>
    </div>
  );
}

export function DiscussionActivity({ end, days, items, available, loading, partialTelegram = [], issues, pending, selected, select, jump }: ActivityProps & {
  selected: string;
  select: (date: string) => void;
  pending: Partial<Record<SourceId, boolean>>;
  jump: () => void;
}) {
  const rows = useMemo(() => activityDays(items, telegramSummaries, end, days, issues, available.includes("reddit")), [items, end, days, issues, available]);
  const { get } = useAnalysisControls();
  const [hidden, hide] = useState<SourceId[]>(() => {
    const shown = get("sources").split(",");
    if (shown[0] === "none") return [...activitySources];
    return activitySources.some(id => shown.includes(id)) ? activitySources.filter(id => !shown.includes(id)) : [];
  });
  const day = rows.find(d => d.date === selected) ?? rows[rows.length - 1];
  const i = rows.indexOf(day);
  const series = activitySources.filter(id => !hidden.includes(id)).map(id => ({
    color: id, name: sourceLabels[id], values: rows.map(d => d.counts[id]),
  }));
  const total = sumVisible(series.map(s => s.values[i]));
  const usesFeed = (row: ActivityDay, id: SourceId) => id !== "telegram" &&
    (!row.snapshot || (id === "reddit" && (row.snapshot.reddit === null || row.counts.reddit !== row.snapshot.reddit)));
  const partial = (id: SourceId, row = day) => {
    if (id === "telegram") return partialTelegram.includes(row.date);
    if (usesFeed(row, id)) return !available.includes(id) || row === rows[0];
    return !!((id === "nervos-talk" && row.snapshot?.repliesPartial) || (id === "reddit" && row.snapshot?.redditPartial));
  };
  useSharePanel("activity", () => {
    const colors = { x: "#1d1c18", "nervos-talk": "#b33220", reddit: "#3c6081", telegram: "#256956" };
    return {
      dates: rows.map(row => row.date), selected: day.date, estimated: !hidden.includes("reddit") && day.estimated,
      partial: series.some(s => rows.some(row => partial(s.color, row) || row.counts[s.color] === null)),
      series: series.map(({ color: id, ...s }) => ({ ...s, id, color: colors[id], partial: partial(id) })),
    };
  });
  const showBreak = !hidden.includes("telegram") && rows[0].date < analysisStart && end >= analysisStart;
  const peak = rows.reduce((best, row, index) => {
    const value = sumVisible(series.map(s => s.values[index]));
    return value !== null && value > best.value ? { date: row.date, value } : best;
  }, { date: "", value: 0 });
  return (
    <section className="analysis-panel discussion-activity" id="analysis-activity">
      <div className="activity-intro">
        <div className="analysis-heading">
          <h2>Discussion Activity<AnalysisHelp label="About Discussion Activity" href="/?view=methodology#analysis">
            Select a day for mood and topics. Source filters affect activity only. Changes are from the previous day.
            {day.counts["nervos-talk"] !== null && " Talk · " + day.topics + (day.topics === 1 ? " topic" : " topics")
              + " and " + day.replies + (day.replies === 1 ? " reply." : " replies.")}
            {showBreak && " Telegram switched to three groups on " + stamp(analysisStart) + "."}
            {!rows[0].snapshot && " Early counts may be incomplete."}
          </AnalysisHelp>{series.length > 0 && <ShareButton target="activity" />}</h2>
          <button type="button" className="snapshot-jump" onClick={jump}>Mood &amp; topics ↓</button>
        </div>
        <div className="activity-date">
          <button type="button" aria-label="Previous day" disabled={i === 0} onClick={() => select(rows[i - 1].date)}>‹</button>
          <time dateTime={day.date}>{formatBriefingDate(day.date)}</time>
          <button type="button" aria-label="Next day" disabled={i === rows.length - 1} onClick={() => select(rows[i + 1].date)}>›</button>
        </div>
        <div className="activity-overview">
          <div className="activity-total" aria-live="polite">
            <strong>{count(total)}</strong>
            <span>{!series.length ? "All hidden" : loading ? "Loading…" : total === null ? "No data"
              : series.length < activitySources.length ? "Shown" : total === 1 ? "Item" : "Items"}</span>
          </div>
          <div className="activity-legend" role="group" aria-label="Sources shown on the chart" aria-live="polite" aria-busy={loading}>
            {activitySources.map(id => {
              const value = day.counts[id];
              const delta = partial(id) || (i === 1 && usesFeed(rows[0], id)) ? null : dailyChange(day, rows[i - 1], id, analysisStart, partialTelegram);
              const checked = !hidden.includes(id);
              const share = checked && value !== null && total ? value * 100 / total : null;
              return (
                <label key={id} data-color={id} data-checked={checked} title={(checked ? "Hide " : "Show ") + sourceLabels[id]}>
                  <span><input type="checkbox" aria-label={sourceLabels[id]} checked={checked} onChange={() =>
                    hide(checked ? [...hidden, id] : hidden.filter(s => s !== id))} />
                    <i aria-hidden="true" />{sourceLabels[id]}
                  </span>
                  <div className="activity-value">
                    <strong>{count(value)}</strong>
                    {!checked ? <small>Hidden</small>
                      : pending[id] && usesFeed(day, id) ? <small>Loading…</small>
                      : value === null ? <small>{partial(id) ? "Unavailable" : "No data"}</small>
                      : partial(id) ? <small>Partial</small>
                      : id === "reddit" && day.estimated ? <small>Est. date</small>
                      : delta !== null && <small title="Change from the previous day">
                        <span className="sr-only">Change from the previous day </span>{changeLabel.format(delta)}
                      </small>}
                  </div>
                  {id === "nervos-talk" && value !== null && <span className="sr-only">
                    {day.topics} topics · {day.replies} replies
                  </span>}
                  {share !== null && <span className="sr-only">{Math.round(share)}% of visible items</span>}
                </label>
              );
            })}
          </div>
        </div>
      </div>
      {!series.length ? <p className="activity-note no-sources">Select a source above or <button type="button" onClick={() => hide([])}>show all sources</button>.</p>
        : <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily discussion counts" stacked />}
      <div className="activity-readout">
        {peak.date && !loading ? <button type="button" onClick={() => select(peak.date)}>
          <span>Peak</span> <b>{stamp(peak.date)}</b> · {count(peak.value)} {peak.value === 1 ? "item" : "items"}
        </button> : <span>{loading && "Loading activity…"}</span>}
        <ReportLink report="daily">Daily figures</ReportLink>
      </div>
    </section>
  );
}

export function CommunityParticipation({ end, days, partialTelegram = [] }: Pick<ActivityProps, "end" | "days" | "partialTelegram">) {
  const rows = useMemo(() => recordedWindow(activityDays([], telegramSummaries, end, days), row => row.counts.telegram !== null), [end, days]);
  const { get } = useAnalysisControls();
  const [selected, select] = useState(() => get("telegramDate"));
  const day = rows.find(d => d.date === selected) ?? rows[rows.length - 1];
  useSharePanel("telegram", () => ({
    selected: day?.date ?? end, partial: !!day && partialTelegram.includes(day.date),
    rows: rows.map(row => ({ date: row.date, people: row.participants, messages: row.counts.telegram })),
  }));
  if (!day) return <section className="analysis-panel community-participation">
    <div className="analysis-heading"><h2>Telegram Participation</h2></div>
    <p>No Telegram summaries for this period.</p></section>;
  const { participants, counts: { telegram: messages } } = day;
  const series: Series[] = [
    { name: "Messages", color: "telegram", values: rows.map(d => d.counts.telegram), bars: true },
    { name: "Distinct users", color: "telegram", values: rows.map(d => d.participants) },
  ];
  return (
    <section className="analysis-panel community-participation">
      <div className="analysis-heading">
        <h2>Telegram Participation<AnalysisHelp label="About Telegram Participation" href="/?view=methodology#analysis">
          Bars count messages. The line counts each participant once per day across groups.
          {rows[0].date < analysisStart && end >= analysisStart && " The dashed line marks the change to three groups on " + stamp(analysisStart) + "."}
        </AnalysisHelp></h2>
        <time dateTime={day.date} aria-live="polite">{formatBriefingDate(day.date)}</time>
      </div>
      <dl className="activity-stats" aria-live="polite" aria-atomic="true">
        <div><dt data-color="telegram">Messages</dt><dd>{count(messages)}</dd></div>
        <div><dt data-color="nervos-talk">Distinct users</dt><dd>{count(participants)}</dd></div>
        <div><dt>Messages per user</dt><dd>{messages !== null && participants ? (messages / participants).toFixed(2) : "—"}</dd></div>
      </dl>
      <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily Telegram participation" />
      <div className="analysis-footnote">
        <span aria-live="polite">{messages === null ? "No summary" : partialTelegram.includes(day.date)
          ? <span className="analysis-flag">Partial coverage</span> : rows.filter(d => d.counts.telegram !== null).length + " days reported"}</span>
        <ReportLink report="daily" metric="telegram">Daily participation</ReportLink></div>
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
  // The overview links to the newest matching reply on each topic. Keep the
  // complete, individually searchable replies in the full report.
  const latestByTopic = new Map<string, typeof filtered[number]>();
  if (!expanded) {
    for (const row of filtered) {
      if (!latestByTopic.has(row.id)) latestByTopic.set(row.id, row);
    }
  }
  const visible = expanded ? filtered : [...latestByTopic.values()].slice(0, 3);
  const loaded = available.includes("nervos-talk");
  const topics = new Set(replies.map(r => r.id));
  const authorReplies = replies.filter(r => r.reply.isTopicAuthor).length;
  const total = (value: number) => loaded ? count(value) : value ? count(value) + "+" : "—";
  useSharePanel("forum", () => ({
    totals: [topics.size, replies.length, authorReplies].map(total), partial: !loaded,
    items: visible.map(({ title, date, reply }) => ({ title, date, author: reply.author || "" })),
    choice: filter, filter: forumFilters.find(([key]) => key === filter)?.[1] ?? "",
  }));
  const selector = (
    <select className="activity-filter" value={filter} aria-label="Filter forum replies"
      onChange={event => set({ forumFilter: event.target.value })}>
      {forumFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
  return (
    <section className="analysis-panel forum-follow-ups" data-expanded={expanded} aria-label="Forum follow-ups">
      {!expanded && <div className="analysis-heading">
        <h2>Forum Follow-ups<AnalysisHelp label="About Forum Follow-ups" href="/?view=methodology#analysis">
          Replies to older Nervos Talk topics. Totals include all follow-ups. The list shows the latest matching reply per topic.
        </AnalysisHelp></h2>
        {selector}
      </div>}
      {loading && !replies.length ? <p className="activity-note">Loading Nervos Talk…</p>
        : !loaded && !replies.length ? <p className="activity-note">Nervos Talk replies are unavailable.</p>
        : <>
          <dl className="activity-stats" aria-label="All follow-ups in the reporting period">
            <div><dt>Topics</dt><dd>{total(topics.size)}</dd></div>
            <div><dt>Replies</dt><dd>{total(replies.length)}</dd></div>
            <div><dt>Author replies</dt><dd>{total(authorReplies)}</dd></div>
          </dl>
          {!loaded && !expanded && <p className="activity-note">Partial coverage</p>}
          {expanded && <ReportTools placeholder="Search replies" searchLabel="Search replies, topics or authors" noun="replies"
            note={!loaded && <span className="analysis-flag">Partial coverage</span>}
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
                    {reply.isTopicAuthor && <b className="forum-author">Topic author</b>}
                  </span>
                  <div>
                    <strong>{title} <span aria-hidden="true">↗</span></strong>
                    {expanded && <>
                      <p>{reply.summary || <TalkReplyText reply={reply} />}</p>
                      {(kind !== "Reply" || picked) && <span className="reply-context">
                        {kind !== "Reply" && <span>{kind}</span>}
                        {picked && <span>In briefings</span>}
                      </span>}
                    </>}
                    <span className="sr-only">Read reply #{reply.postNumber} on Nervos Talk (opens in a new tab)</span>
                  </div>
                </a>
              </li>)}
          </ul> : <p className="activity-note">No matching replies in this period.</p>}
          {!expanded && replies.length > 0 && <footer className="forum-footer">
            {filtered.length > 0
              ? <span role="status">{filter === "all" ? "Latest replies" :
                  count(filtered.length) + (filtered.length === 1 ? " reply" : " replies") + " · " + count(latestByTopic.size) +
                  (latestByTopic.size === 1 ? " topic" : " topics")}</span>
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
