import Link from "next/link";
import { useState } from "react";
import { CommunityParticipation, DiscussionActivity, ForumFollowUps, PickDate } from "./analysis-activity";
import { DeveloperMomentum, EcosystemBreakdown, PriceSentiment } from "./analysis-reports";
import { QuestionTracker } from "./question-tracker";
import { ProjectSpotlight } from "./project-spotlight";
import type { SourceId, Topic } from "../lib/briefing";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import { analysisDays, analysisStart, reportingDates, type AnalysisDay } from "../lib/analysis";
import { platformNames } from "../lib/community-sentiment";
import { formatBriefingDate as formatDay } from "../lib/daily-briefing-date";
import { discussionContext } from "../lib/discussion-notes";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { TopicDialog, type TopicSelection } from "./discussion-notes";
import { reports } from "../lib/analysis-navigation";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories";
import { ReportNav, ReportLink, useAnalysisControls } from "./analysis-navigation";
import { DailyFigures } from "./daily-figures";
import "./analysis.css";

const tones = ["positive", "neutral", "negative"] as const;

function moodLabel(day: AnalysisDay) {
  const { mood } = day;
  if (!day.issueDay) return "No edition";
  return mood ? tones.map(t => mood[t] + "% " + t).join(", ") : "Insufficient evidence";
}

function MoodHistory({ days, selected, select }: {
  days: AnalysisDay[]; selected: string; select: (day: string) => void;
}) {
  const current = days.find(d => d.date === selected);
  const ready = days.length === 30;
  const changed = days.filter(day => day.previousAvailable && day.topics.length && day.topics[0].previousRank !== 1);
  return (
    <section className="mood-history" aria-labelledby="trend-title">
      <div className="analysis-heading">
        <h2 id="trend-title">30-Day Mood Trend</h2>
        <span>{days.filter(day => day.mood).length} of 30 days with data</span>
      </div>
      {ready ? <>
        <div className="mood-chart" role="group" aria-label="Community mood by UTC date">
          {days.map(day => {
            const label = [formatDay(day.date), moodLabel(day), day.topics[0]?.name, day.partial && day.issueDay && "Partial coverage"].filter(Boolean).join(" · ");
            return (
              <button key={day.date} type="button" title={label} aria-label={label} aria-pressed={day.date === selected}
                className={day.mood ? "" : "no-mood"} onClick={() => select(day.date)}>
                {day.mood && tones.map(t => <i key={t} className={t} style={{ height: day.mood![t] + "%" }} />)}
              </button>
            );
          })}
        </div>
        <div className="mood-range"><span>{formatDay(days[0].date)}</span><span>{formatDay(days[29].date)}</span></div>
        <PickDate label="Mood trend date" rows={days} selected={selected} select={select} />
        {current && <div className="trend-selection" role="status">
          {formatDay(current.date)} · {moodLabel(current)}{current.topics[0] && " · No. 1 " + current.topics[0].name}
        </div>}
        <p>Choose a day to update Hot Topics and Community Mood above. Stripes mark missing estimates.</p>
        {changed.length > 0 && <div className="lead-changes">
          <h3>Changes at No. 1</h3>
          {changed.map(day => <button type="button" key={day.date} onClick={() => select(day.date)}>
            <time dateTime={day.date}>{formatDay(day.date)}</time> {day.topics[0].name}
          </button>)}
        </div>}
      </> : <>
        <div className="mood-progress" aria-hidden="true">
          {Array.from({ length: 30 }, (_, i) => <i key={i} className={days[i] ? days[i].mood ? "observed" : "no-mood" : ""} />)}
        </div>
        <p>The three-group Telegram sample began on {formatDay(analysisStart)}. The chart will appear after 30 calendar days. Stripes mark missing estimates.</p>
      </>}
    </section>
  );
}

function DailySentiment({ issues, days }: { issues: readonly PublishedDiscussionSummary[]; days: AnalysisDay[] }) {
  const [selected, select] = useState("");
  const [topic, open] = useState<TopicSelection | null>(null);
  const day = days.find(d => d.date === selected) ?? days.at(-1);
  if (!day) return <p>No comparable mood data is available yet.</p>;
  const { date, mood } = day;
  const context = discussionContext(issues, telegramSummaries, date);
  const sources = day.sources.map(source => platformNames[source as keyof typeof platformNames]);
  return (
    <>
      <div className="analysis-columns" aria-live="polite">
        <section>
          <div className="analysis-heading"><h2>Hot Topics</h2>
            {days.length === 1 ? <span>{formatDay(date)} · UTC</span> : (
              <PickDate label="Hot topics and mood date" rows={days} selected={date} select={select} />
            )}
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
          </ol> : <p>No topic ranking for this date.</p>}
          {day.previousAvailable && <footer className="analysis-footnote">Rank changes from the previous UTC day.</footer>}
        </section>
        <section>
          <div className="analysis-heading"><h2>Community Mood</h2><Link href="/?view=methodology#mood">Methodology ↗</Link></div>
          {mood ? <div className="analysis-distribution">
            <div className="mood-wheel" aria-hidden="true" style={{ background: "conic-gradient(var(--positive) " + mood.positive +
              "%, var(--neutral) 0 " + (100 - mood.negative) + "%, var(--negative) 0)" }} />
            <dl>{tones.map(t => <div key={t}><dt><i className={t} />{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
          </div> : <p>{moodLabel(day)} for {formatDay(date)}.</p>}
          <div className="analysis-coverage">
            <time dateTime={date}>{formatDay(date)} · UTC</time>
            {day.sample !== null && <span>{day.sample.toLocaleString("en-US")} items{day.partial && " · Partial coverage"}</span>}
            {sources.length > 0 && <span>{sources.join(" · ")}</span>}
            {day.issueDay && <a href={"/?view=digest&day=" + day.issueDay} target="_blank" rel="noopener noreferrer">Read the {formatDay(date)} briefing ↗</a>}
          </div>
        </section>
      </div>
      <MoodHistory days={days} selected={date} select={select} />
      {topic && <TopicDialog topic={topic} onClose={() => open(null)} />}
    </>
  );
}

export function Analysis({ issues, activity, items, available, loading, forumLoading }: {
  issues: readonly PublishedDiscussionSummary[];
  activity: DeveloperActivitySnapshot | null;
  items: readonly Topic[];
  available: readonly SourceId[];
  loading: boolean;
  forumLoading: boolean;
}) {
  const { report, get, set } = useAnalysisControls();
  const days: 7 | 30 = get("days") === "30" ? 30 : 7;
  const end = issues[0]?.windowStart.slice(0, 10);
  if (!end) return <section className="analysis"><h1>Analysis</h1><p>No daily data is available yet.</p></section>;
  const dates = reportingDates(end, days);
  const history = analysisDays(issues);
  const partialTelegram = issues.filter(issue =>
    issue.sentiment?.gaps.some(gap => gap.startsWith("telegram:"))).map(issue => issue.windowStart.slice(0, 10));
  const sources = [...available];
  if (telegramSummaries.some(summary => summary.date === end)) sources.push("telegram");
  const period = { end, days, issues, items, loading, available: sources, partialTelegram };
  return (
    <div className={report ? "analysis analysis-report" : "analysis"}>
      <header className="analysis-header">
        <h1 tabIndex={-1}>{report ? reports[report] : "Analysis"}</h1>
        {report === "watch" ? <time dateTime={end}>Past {discussionSummaryArchiveDays} days · Through {formatDay(end)} UTC</time> : <>
          <time dateTime={end}>{formatDay(dates[0])} – {formatDay(end)} · UTC</time>
          <div className="analysis-period" role="group" aria-label="Analysis window">
            {([7, 30] as const).map(n => <button type="button" key={n}
              aria-pressed={n === days} onClick={() => set({ days: n === 30 ? "30" : "", replyDate: "" })}>Past {n} days</button>)}
          </div>
        </>}
      </header>
      <ReportNav report={report} />
      {report === "projects" ? <ProjectSpotlight {...period} expanded />
        : report === "forum" ? <ForumFollowUps {...period} loading={forumLoading} expanded />
        : report === "watch" ? <QuestionTracker issues={issues} expanded />
        : report === "daily" ? <DailyFigures {...period} history={history} />
        : <>
          <p className="report-intro">The selected period ends on the latest briefing date. Mood, tracked issues and developer rankings show their own dates.</p>
          <DiscussionActivity {...period} />
          <ReportLink report="daily">Compare daily figures</ReportLink>
          <DailySentiment issues={issues} days={history} />
          <div className="analysis-columns">
            <EcosystemBreakdown issues={issues} dates={dates} />
            <CommunityParticipation {...period} />
          </div>
          <div className="analysis-columns">
            <ForumFollowUps {...period} loading={forumLoading} />
            <QuestionTracker issues={issues} />
          </div>
          <div className="analysis-columns">
            <ProjectSpotlight key={days} {...period} />
            <DeveloperMomentum activity={activity} />
          </div>
          <PriceSentiment dates={dates} history={history} />
        </>}
      <footer className="report-end">
        <Link href="/?view=methodology#analysis">How we calculate these figures ↗</Link>
      </footer>
    </div>
  );
}
