import Link from "next/link";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { CommunityParticipation, DiscussionActivity, ForumFollowUps } from "./analysis-activity";
import { DeveloperMomentum, EcosystemBreakdown, PriceSentiment } from "./analysis-reports";
import { QuestionTracker } from "./question-tracker";
import { ProjectSpotlight } from "./project-spotlight";
import type { SourceId, Topic } from "../lib/briefing";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import { analysisDays, analysisStart, analysisWindowDays, reportingDates, snapshotForDate, type AnalysisDay } from "../lib/analysis";
import { briefingArchive } from "../lib/briefing-archive";
import { platformNames } from "../lib/community-sentiment";
import { formatBriefingDate as formatDay } from "../lib/daily-briefing-date";
import { discussionContext } from "../lib/discussion-notes";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import { reports } from "../lib/analysis-navigation";
import { MethodHelp } from "./sentiment-column";
import { ReportNav, useAnalysisControls } from "./analysis-navigation";
import { DailyFigures } from "./daily-figures";
import { scrubDays } from "./chart-selection";
import "./analysis.css";

const tones = ["positive", "neutral", "negative"] as const;

function moodLabel(day: AnalysisDay) {
  const { mood } = day;
  if (!day.issueDay) return "No edition";
  return mood ? tones.map(t => mood[t] + "% " + t).join(", ") : "Insufficient evidence";
}

function moodSummary({ positive, negative, neutral }: NonNullable<AnalysisDay["mood"]>) {
  const gap = Math.abs(positive - negative);
  if (neutral === 100) return "All sampled opinions were neutral.";
  if (gap === 0) return "Positive and negative opinions had equal shares.";
  return (positive > negative ? "Positive" : "Negative") + " opinions outweighed " +
    (positive > negative ? "negative" : "positive") + " ones by " + gap + " percentage point" + (gap === 1 ? "." : "s.");
}

function MoodHistory({ days, selected, select }: {
  days: AnalysisDay[]; selected: string; select: (day: string) => void;
}) {
  const group = useId();
  const current = days.find(d => d.date === selected);
  const ready = days.length >= 30;
  const slots = days.length;
  const changed = days.filter(day => day.previousAvailable && day.topics.length && day.topics[0].previousRank !== 1);
  return (
    <section className="mood-history" aria-labelledby="trend-title">
      <div className="analysis-heading">
        <h2 id="trend-title">Community Mood Trend</h2>
        <span>{days.filter(day => day.mood).length} of {slots} days with data</span>
      </div>
      <div className={ready ? "mood-chart" : "mood-progress"} style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}
        onPointerMove={scrubDays(days, select)} role="radiogroup" aria-label="Community mood by UTC date">
        {days.map(day => {
          const label = [formatDay(day.date), moodLabel(day), day.topics[0]?.name, day.partial && day.issueDay && "Partial coverage"].filter(Boolean).join(" · ");
          return (
            <label key={day.date} title={label}>
              <input type="radio" name={group} value={day.date} checked={day.date === selected}
                aria-label={label} onChange={() => select(day.date)} />
              {!day.mood ? <i className="no-mood" /> : ready
                ? tones.map(t => <i key={t} className={t} style={{ height: day.mood![t] + "%" }} />)
                : <i className="observed" />}
            </label>
          );
        })}
      </div>
      <div className="mood-range"><span>{formatDay(days[0].date)}</span><span>{formatDay(days.at(-1)!.date)}</span></div>
      {current && days.length > 1 && <div className="trend-selection" role="status">
        {formatDay(current.date)} · {moodLabel(current)}{current.topics[0] && " · No. 1 " + current.topics[0].name}
      </div>}
      <p>{!ready && "Comparable coverage began on " + formatDay(analysisStart) + ". Daily percentages will appear here after 30 days. "}
        {days.length > 1 && "Select a day to update the snapshot above. "}Stripes mark missing estimates.</p>
      {ready && changed.length > 0 && <div className="lead-changes">
        <h3>Changes at No. 1</h3>
        {changed.map(day => <button type="button" key={day.date} onClick={() => select(day.date)}>
          <time dateTime={day.date}>{formatDay(day.date)}</time> {day.topics[0].name}
        </button>)}
      </div>}
    </section>
  );
}

function DailyOverview({ issues, history, dates, children }: {
  issues: readonly PublishedDiscussionSummary[];
  history: AnalysisDay[];
  dates: string[];
  children: (date: string, select: (date: string) => void) => ReactNode;
}) {
  const snapshot = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState("");
  const [topic, open] = useState<TopicSelection | null>(null);
  const latest = dates[dates.length - 1];
  const date = dates.includes(selection) ? selection : latest;
  const index = dates.indexOf(date);
  const select = (next: string) => setSelection(next === latest ? "" : next);
  const day = snapshotForDate(date, history, issues);
  const { mood } = day;
  const firstTopic = day.topics[0]?.name;
  const context = useMemo(() => discussionContext(issues, telegramSummaries, date), [issues, date]);
  const archive = useMemo(() => briefingArchive(issues), [issues]);
  const sources = day.sources.map(source => platformNames[source as keyof typeof platformNames]);
  const empty = !mood && !day.topics.length;
  const nearby = empty ? issues.flatMap(issue => {
    const reportingDay = issue.windowStart.slice(0, 10);
    const today = issue.sentiment?.today;
    return dates.includes(reportingDay) && (today?.mood || today?.topics.length) ? [reportingDay] : [];
  }).sort((a, b) => Math.abs(dates.indexOf(a) - index) - Math.abs(dates.indexOf(b) - index)).slice(0, 3) : [];
  return (
    <>
      <section className="daily-overview" aria-label="Daily snapshot">
        <header className="snapshot-bar">
          <span className="snapshot-kicker">Daily snapshot</span>
          <div className="snapshot-date" role="group" aria-label="Selected UTC day">
            <button type="button" aria-label="Previous day" disabled={index === 0} onClick={() => select(dates[index - 1])}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="M10 2 4 8l6 6" /></svg>
            </button>
            <time dateTime={date} aria-live="polite" aria-atomic="true">{formatDay(date)} <small>UTC</small></time>
            <button type="button" aria-label="Next day" disabled={date === latest} onClick={() => select(dates[index + 1])}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m6 2 6 6-6 6" /></svg>
            </button>
          </div>
          <button className="snapshot-latest" type="button" disabled={date === latest} onClick={() => select(latest)}>
            {date === latest ? "Latest day" : "Back to latest"}
          </button>
          {day.issueDay && <a className="snapshot-briefing" href={archive.href(day.issueDay)} target="_blank" rel="noopener noreferrer"
            aria-label={"Read the " + formatDay(date) + " briefing in a new tab"} title="Read briefing">
            <span>Read briefing ↗</span>
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M5 5H2v14a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V3H6v16a2 2 0 0 1-2 2M9 7h9M9 11h9M9 15h4m1 0h4" />
            </svg>
          </a>}
          <button type="button" className="snapshot-jump" aria-label={"Show mood and topics for " + formatDay(date) + ". " +
            moodLabel(day) + (firstTopic ? ". Top topic " + firstTopic : ". No ranking")}
            onClick={() => {
              snapshot.current?.focus({ preventScroll: true });
              snapshot.current?.scrollIntoView({ block: "start" });
            }}>
            <span>Mood</span>
            {mood ? <span className="jump-meter" aria-hidden="true">
              {tones.map(t => <i key={t} className={t} style={{ width: mood[t] + "%" }} />)}
            </span> : <span>—</span>}
            <span className="jump-topic">{firstTopic ? "#1 " + firstTopic : "No ranked topics"}</span>
            <span aria-hidden="true">↓</span>
          </button>
        </header>
        <div className="analysis-lead">
          {children(date, select)}
          <div className="analysis-snapshot" ref={snapshot} tabIndex={-1} role="group" aria-live="polite"
            aria-label={"Mood and topics for " + formatDay(date)} data-empty={empty}>
            <section>
              <div className="analysis-heading">
                <h2>Community Mood<MethodHelp section="mood" /></h2>
              </div>
              {mood ? <div className="analysis-distribution">
                <div className="mood-wheel" style={{ background: "conic-gradient(var(--positive) " + mood.positive +
                  "%, var(--neutral) 0 " + (100 - mood.negative) + "%, var(--negative) 0)" }}>
                  <span><b>{day.sample?.toLocaleString("en-US")}</b>items</span>
                </div>
                <dl>{tones.map(t => <div key={t}><dt><i className={t} />{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
              </div> : <p>{day.sample ? "Insufficient evidence for a mood estimate." : "No mood estimate was published for this day."}</p>}
              {mood && <p className="mood-summary">{moodSummary(mood)}</p>}
              {date < analysisStart && (mood || day.topics.length > 0) && <p className="scope-note">Earlier Telegram coverage · Excluded from trends</p>}
              {day.sample !== null && day.sample > 0 && <details className="analysis-coverage">
                <summary>{day.partial ? "Partial coverage" : "Sample details"} · {sources.length} {sources.length === 1 ? "source" : "sources"}</summary>
                <p>{sources.join(" · ")}</p>
                <p>Shares reflect weighted opinions in the sample. {day.partial && "Some discussions may be missing. "}
                  {history.length === 1 && date >= analysisStart && "The mood trend will appear after 30 days of comparable coverage."}</p>
              </details>}
            </section>
            <section>
              <div className="analysis-heading">
                <h2>Hot Topics<MethodHelp section="topics" /></h2>
              </div>
              {day.topics.length ? <ol className="analysis-topics">
                {day.topics.map(({ name, rank, previousRank }) => {
                  const coverage = context.forTopic(name, date);
                  const delta = previousRank === null ? null : previousRank - rank;
                  return <li key={name}>
                    <span>{String(rank).padStart(2, "0")}</span>
                    {coverage.length ? <button className="topic-open" type="button" aria-haspopup="dialog"
                      onClick={e => { e.currentTarget.focus({ preventScroll: true }); open({ name, start: date, end: date, days: coverage }); }}>
                      {name}
                    </button> : <strong>{name}</strong>}
                    {day.previousAvailable && <small>{delta === null ? "New" : delta === 0 ? "–" : (delta > 0 ? "↑ " : "↓ ") + Math.abs(delta)}</small>}
                  </li>;
                })}
              </ol> : <p>No topics were ranked for this day.</p>}
              {day.previousAvailable && day.topics.length > 0 && <footer className="analysis-footnote">Rank changes from the previous UTC day.</footer>}
            </section>
            {nearby.length > 0 && <div className="snapshot-nearby">
              <h3>Nearby days with analysis</h3>
              {nearby.map(d => <button key={d} type="button" onClick={() => select(d)}>
                <time dateTime={d}>{formatDay(d)}</time> <span aria-hidden="true">→</span>
              </button>)}
            </div>}
          </div>
        </div>
      </section>
      {history.length > 1 && <MoodHistory days={history} selected={date} select={select} />}
      {topic && <TopicDialog topic={topic} onClose={() => open(null)} />}
    </>
  );
}

export function Analysis({ issues, activity, items, available, xLoading, redditLoading, forumLoading }: {
  issues: readonly PublishedDiscussionSummary[];
  activity: DeveloperActivitySnapshot | null;
  items: readonly Topic[];
  available: readonly SourceId[];
  xLoading: boolean;
  redditLoading: boolean;
  forumLoading: boolean;
}) {
  const { report } = useAnalysisControls();
  const days = analysisWindowDays;
  const end = issues[0]?.windowStart.slice(0, 10);
  if (!end) return <section className="analysis"><h1>Analysis</h1><p>No daily data is available yet.</p></section>;
  const dates = reportingDates(end, days);
  const history = analysisDays(issues);
  const partialTelegram = issues.filter(issue =>
    issue.sentiment?.gaps.some(gap => gap.startsWith("telegram:"))).map(issue => issue.windowStart.slice(0, 10));
  const sources = [...available];
  if (telegramSummaries.some(summary => summary.date === end)) sources.push("telegram");
  const loading = xLoading || redditLoading || forumLoading;
  const period = { end, days, issues, items, loading, available: sources, partialTelegram } as const;
  return (
    <div className={report ? "analysis analysis-report" : "analysis"}>
      <header className="analysis-header">
        <h1 tabIndex={-1}>{report ? reports[report] : "Analysis"}</h1>
        <div className="analysis-window">
          <span>{days} days · UTC</span>
          <time dateTime={end}>{formatDay(dates[0])} – {formatDay(end)}</time>
        </div>
      </header>
      <ReportNav report={report} />
      {report === "projects" ? <ProjectSpotlight {...period} expanded />
        : report === "forum" ? <ForumFollowUps {...period} loading={forumLoading} expanded />
        : report === "watch" ? <QuestionTracker issues={issues} expanded />
        : report === "daily" ? <DailyFigures {...period} history={history} />
        : <>
          <DailyOverview issues={issues} history={history} dates={dates}>
            {(selected, select) => <DiscussionActivity {...period} selected={selected} select={select}
              pending={{ x: xLoading, "nervos-talk": forumLoading, reddit: redditLoading }} />}
          </DailyOverview>
          <div className="analysis-columns">
            <EcosystemBreakdown issues={issues} dates={dates} />
            <CommunityParticipation {...period} />
          </div>
          <div className="analysis-columns">
            <ProjectSpotlight {...period} />
            <DeveloperMomentum activity={activity} />
          </div>
          <div className="analysis-columns">
            <ForumFollowUps {...period} loading={forumLoading} />
            <QuestionTracker issues={issues} />
          </div>
          <PriceSentiment dates={dates} history={history} />
        </>}
      <footer className="report-end">
        <Link href="/?view=methodology#analysis">How we calculate these figures ↗</Link>
      </footer>
    </div>
  );
}
