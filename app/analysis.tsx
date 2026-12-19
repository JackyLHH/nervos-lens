import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { CommunityParticipation, DiscussionActivity, ForumFollowUps } from "./analysis-activity";
import { DeveloperMomentum, EcosystemBreakdown, PriceSentiment } from "./analysis-reports";
import { QuestionTracker } from "./question-tracker";
import { ProjectSpotlight } from "./project-spotlight";
import type { SourceId, Topic } from "../lib/briefing";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import { analysisDays, analysisStart, analysisWindowDays, reportingDates, type AnalysisDay } from "../lib/analysis";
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
        {days.length > 1 && "Select a day on the bar to update Hot Topics and Community Mood above. "}Stripes mark missing estimates.</p>
      {ready && changed.length > 0 && <div className="lead-changes">
        <h3>Changes at No. 1</h3>
        {changed.map(day => <button type="button" key={day.date} onClick={() => select(day.date)}>
          <time dateTime={day.date}>{formatDay(day.date)}</time> {day.topics[0].name}
        </button>)}
      </div>}
    </section>
  );
}

function DailySentiment({ issues, days, children }: { children: ReactNode; issues: readonly PublishedDiscussionSummary[]; days: AnalysisDay[] }) {
  const [selected, select] = useState("");
  const [topic, open] = useState<TopicSelection | null>(null);
  const day = days.find(d => d.date === selected) ?? days.at(-1);
  if (!day) return <>{children}<p className="activity-note">No comparable mood data is available yet.</p></>;
  const { date, mood } = day;
  const context = discussionContext(issues, telegramSummaries, date);
  const sources = day.sources.map(source => platformNames[source as keyof typeof platformNames]);
  return (
    <>
      <div className="analysis-lead">
        {children}
        <div className="analysis-snapshot" aria-live="polite">
          <section>
            <div className="analysis-heading">
              <h2>Community Mood<MethodHelp section="mood" /></h2>
              <time dateTime={date}>{formatDay(date)}</time>
            </div>
            {mood ? <div className="analysis-distribution">
              <div className="mood-wheel" style={{ background: "conic-gradient(var(--positive) " + mood.positive +
                "%, var(--neutral) 0 " + (100 - mood.negative) + "%, var(--negative) 0)" }}>
                <span><b>{day.sample?.toLocaleString("en-US")}</b>items</span>
              </div>
              <dl>{tones.map(t => <div key={t}><dt><i className={t} />{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
            </div> : <p>{moodLabel(day)} for {formatDay(date)}.</p>}
            {mood && <p className="mood-summary">{moodSummary(mood)}</p>}
            {day.sample !== null && <details className="analysis-coverage">
              <summary>{day.partial ? "Partial coverage" : "Sample details"} · {sources.length} {sources.length === 1 ? "source" : "sources"}</summary>
              <p>{sources.join(" · ")}</p>
              <p>Shares reflect weighted opinions in the sample. {day.partial && "Some discussions may be missing. "}
                {days.length === 1 && "The mood trend will appear after 30 days of comparable coverage."}</p>
            </details>}
          </section>
          <section>
            <div className="analysis-heading">
              <h2>Hot Topics<MethodHelp section="topics" /></h2>
              {day.issueDay && <a href={briefingArchive(issues).href(day.issueDay)} target="_blank" rel="noopener noreferrer"
                aria-label={"Read the " + formatDay(date) + " briefing in a new tab"}>Read briefing ↗</a>}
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
        </div>
      </div>
      {days.length > 1 && <MoodHistory days={days} selected={date} select={select} />}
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
          <DailySentiment issues={issues} days={history}>
            <DiscussionActivity {...period} pending={{ x: xLoading, "nervos-talk": forumLoading, reddit: redditLoading }} />
          </DailySentiment>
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
