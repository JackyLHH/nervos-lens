import { useId, useMemo, useState } from "react";
import { analysisStart } from "../lib/analysis";
import { activityDays, activitySources, dailyChange, forumFollowUps, type ActivityDay } from "../lib/analysis-activity";
import { sourceLabels, topicCountFormat, type SourceId, type Topic } from "../lib/briefing";
import { formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import "./analysis-activity.css";

type ActivityProps = {
  end: string;
  days: 7 | 30;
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
      <div className="activity-hit">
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

function PickDate({ label, rows, selected, select }: {
  label: string;
  rows: ActivityDay[]; selected: string; select: (date: string) => void;
}) {
  return (
    <label className="activity-date">UTC
      <select value={selected} onChange={e => select(e.target.value)} aria-label={label}>
        {rows.slice().reverse().map(row => <option key={row.date} value={row.date}>{formatBriefingDate(row.date)}</option>)}
      </select>
    </label>
  );
}

export function DiscussionActivity({ end, days, items, available, loading, partialTelegram = [] }: ActivityProps) {
  const rows = useMemo(() => activityDays(items, telegramSummaries, end, days), [items, end, days]);
  const [selected, select] = useState("");
  const [hidden, hide] = useState<SourceId[]>([]);
  const day = rows.find(d => d.date === selected) ?? rows[rows.length - 1];
  const i = rows.indexOf(day);
  const series = activitySources.filter(id => !hidden.includes(id)).map(id => ({
    color: id, name: sourceLabels[id], values: rows.map(d => d.counts[id]),
  }));
  const partial = (id: SourceId) => id === "telegram"
    ? partialTelegram.includes(day.date) : !available.includes(id);
  const showBreak = !hidden.includes("telegram") && rows[0].date < analysisStart && end >= analysisStart;
  return (
    <section className="analysis-panel discussion-activity">
      <div className="analysis-heading">
        <h2>Discussion Activity</h2>
        <PickDate label="Discussion activity date in UTC" rows={rows} selected={day.date} select={select} />
      </div>
      <div className="activity-legend">
        {activitySources.map(id => {
          const value = day.counts[id];
          const delta = partial(id) || (days === 30 && i === 1 && id !== "telegram") ? null : dailyChange(day, rows[i - 1], id, analysisStart, partialTelegram);
          const checked = !hidden.includes(id);
          return (
            <label key={id} data-color={id} data-checked={checked}>
              <span><input type="checkbox" checked={checked} onChange={() =>
                hide(checked ? [...hidden, id] : hidden.filter(s => s !== id))} />{sourceLabels[id]}</span>
              <strong>{count(value)}</strong>
              {loading && id !== "telegram" ? <small>Loading…</small>
                : partial(id) ? <small>{value === null ? "Unavailable" : "Partial"}</small>
                : id === "reddit" && day.estimated ? <small>Est. date</small>
                : delta !== null && <small>{changeLabel.format(delta)}</small>}
              <em>{id === "nervos-talk" && value !== null
                ? day.topics + (day.topics === 1 ? " topic · " : " topics · ") + day.replies + (day.replies === 1 ? " reply" : " replies") : units[id]}</em>
            </label>
          );
        })}
      </div>
      {!series.length ? <p className="activity-note">Select a source to plot its daily counts.</p>
        : <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily discussion counts" />}
      <p className="activity-note">Select a day to see counts and changes from the day before. Gaps mean no records were available.
        {showBreak && " Telegram switched to three groups on " + stamp(analysisStart) + "."}
        {days === 30 && " The oldest day may be partial."}</p>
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
        <PickDate label="Participation date in UTC" rows={rows} selected={day.date} select={select} />
      </div>
      <dl className="activity-stats">
        <div><dt data-color="telegram">Messages</dt><dd>{count(messages)}</dd></div>
        <div><dt data-color="nervos-talk">Distinct users</dt><dd>{count(participants)}</dd></div>
        <div><dt>Per user</dt><dd>{messages !== null && participants ? (messages / participants).toFixed(2) : "—"}</dd></div>
      </dl>
      <DailyPlot rows={rows} series={series} selected={day.date} select={select} label="Daily Telegram participation" />
      <p className="activity-note">Telegram · {messages === null ? "No summary for this day." : partialTelegram.includes(day.date)
        ? "Partial coverage." : "Each sender counts once per UTC day."}
        {rows[0].date < analysisStart && end >= analysisStart && " The dashed line marks the switch to three groups on " + stamp(analysisStart) + "."}</p>
    </section>
  );
}

const filters = ["In briefings", "All replies", "Author replies", "Updates", "Questions"] as const;
const perPage = 3;
export function ForumFollowUps({ end, days, items, available, loading, issues }: ActivityProps & {
  issues?: readonly PublishedDiscussionSummary[];
}) {
  const replies = useMemo(() => forumFollowUps(items, end, days, issues), [items, end, days, issues]);
  const [selected, setFilter] = useState("");
  const filter = selected || (replies.some(r => r.picked) ? "In briefings" : "All replies");
  const [page, setPage] = useState(0);
  const filtered = replies.filter(r => filter === "In briefings" ? r.picked
    : filter === "Author replies" ? r.reply.isTopicAuthor
    : filter === "Updates" ? r.kind !== "Reply" && r.kind !== "Question"
    : filter === "Questions" ? r.kind === "Question" : true);
  const pages = Math.ceil(filtered.length / perPage);
  const current = Math.min(page, Math.max(pages - 1, 0));
  const loaded = available.includes("nervos-talk");
  const first = current * perPage;
  const topics = new Set(replies.map(r => r.id));
  const authors = replies.filter(r => r.reply.isTopicAuthor);
  return (
    <section className="analysis-panel forum-follow-ups">
      <div className="analysis-heading">
        <h2>Forum Follow-ups</h2>
        <select className="activity-filter" value={filter} aria-label="Filter forum replies"
          onChange={e => { setFilter(e.target.value); setPage(0); }}>
          {filters.map(f => <option key={f}>{f}</option>)}
        </select>
      </div>
      {loading && !replies.length ? <p className="activity-note">Loading Nervos Talk…</p>
        : !loaded && !replies.length ? <p className="activity-note">Nervos Talk replies are unavailable.</p>
        : <>
          <dl className="activity-stats">
            <div><dt>Older topics</dt><dd>{count(topics.size)}</dd></div>
            <div><dt>Replies</dt><dd>{count(replies.length)}</dd></div>
            <div><dt>Author replies</dt><dd>{count(authors.length)}</dd></div>
          </dl>
          <p className="activity-note">{!loaded && "Partial coverage. "}Replies to topics opened on an earlier UTC day.
            {filter === "In briefings" && " Showing replies cited in the daily editions."}</p>
          <ul role="list" className="activity-replies">
            {filtered.slice(first, first + perPage).map(({ title, date, reply, kind }) =>
              <li key={reply.id}>
                <a href={reply.url} target="_blank" rel="noopener noreferrer">
                  <span><time dateTime={date}>{stamp(date)}</time>{reply.isTopicAuthor && " · Author"}{kind !== "Reply" && " · " + kind} ↗</span>
                  <strong>{title}</strong>
                  {reply.summary && <p>{reply.summary}</p>}
                </a>
              </li>)}
          </ul>
          {!filtered.length && <p className="activity-note">No matching replies in this period.</p>}
          {pages > 1 && <div className="activity-pagination">
            <button disabled={current === 0} onClick={() => setPage(current - 1)}>← Previous</button>
            <span>{current + 1} of {pages}</span>
            <button disabled={current + 1 >= pages} onClick={() => setPage(current + 1)}>Next →</button>
          </div>}
        </>}
    </section>
  );
}
