import { AnalysisSharing, ShareButton, useShareField } from "./analysis-share";
import Link from "next/link";
import { useId, useMemo, useState, type ReactNode } from "react";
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
import { AnalysisHelp } from "./analysis-help";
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

function MoodHistory({ days, selected, select }: {
  days: AnalysisDay[]; selected: string; select: (day: string) => void;
}) {
  const group = useId();
  const current = days.find(d => d.date === selected);
  if (days.length < 30) return null;
  const slots = days.length;
  const changed = days.filter(day => day.previousAvailable && day.topics.length && day.topics[0].previousRank !== 1);
  return (
    <section className="analysis-panel mood-history" aria-labelledby="trend-title">
      <div className="analysis-heading">
        <h2 id="trend-title">Community Mood Trend<AnalysisHelp label="About mood trends" href="/?view=methodology#mood">
          Each bar shows the daily mix of opinions. Stripes mark missing estimates. Choose a day to update the overview.
        </AnalysisHelp></h2>
        <span>{days.filter(day => day.mood).length} of {slots} days with data</span>
      </div>
      <div className="mood-chart" style={{ gridTemplateColumns: `repeat(${slots}, minmax(0, 1fr))` }}
        onPointerMove={scrubDays(days, select)} role="radiogroup" aria-label="Community mood by UTC date">
        {days.map(day => {
          const label = [formatDay(day.date), moodLabel(day), day.topics[0]?.name, day.partial && day.issueDay && "Partial coverage"].filter(Boolean).join(" · ");
          return (
            <label key={day.date} title={label}>
              <input type="radio" name={group} value={day.date} checked={day.date === selected}
                aria-label={label} onChange={() => select(day.date)} />
              {!day.mood ? <i className="no-mood" /> : tones.map(t => <i key={t} className={t} style={{ height: day.mood![t] + "%" }} />)}
            </label>
          );
        })}
      </div>
      <div className="mood-range"><span>{formatDay(days[0].date)}</span><span>{formatDay(days.at(-1)!.date)}</span></div>
      {current && days.length > 1 && <div className="trend-selection" role="status">
        {formatDay(current.date)} · {moodLabel(current)}{current.topics[0] && " · No. 1 " + current.topics[0].name}
      </div>}
      {changed.length > 0 && <div className="lead-changes">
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
  children: (date: string, select: (date: string) => void, jump: () => void) => ReactNode;
}) {
  const snapshotId = useId();
  const { get, set } = useAnalysisControls();
  const selection = get("date");
  const [topic, open] = useState<TopicSelection | null>(null);
  const latest = dates[dates.length - 1];
  const date = dates.includes(selection) ? selection : latest;
  const index = dates.indexOf(date);
  const select = (next: string) => set({ date: next === latest ? "" : next });
  const day = snapshotForDate(date, history, issues);
  const { mood } = day;
  useShareField("date", date);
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
      <section className="daily-overview" aria-label="Activity, mood and topics">
        <div className="analysis-lead">
          {children(date, select, () => {
            const element = document.getElementById(snapshotId);
            element?.focus({ preventScroll: true });
            element?.scrollIntoView({ block: "start" });
          })}
          <div className="analysis-snapshot" id={snapshotId} tabIndex={-1} role="group" aria-live="polite"
            aria-label={"Mood and topics for " + formatDay(date)}>
            <section className="analysis-panel" id="analysis-snapshot">
              <div className="analysis-heading">
                <h2>Community Mood<AnalysisHelp label="About Community Mood" href="/?view=methodology#mood">
                  The percentages reflect weighted opinions from a separate sample. Activity filters don’t change them.
                  {sources.length > 0 && " Sources include " + sources.join(", ") + "."}
                  {day.partial && " Some discussions may be missing."}
                  {history.length < 30 && " The trend chart appears after 30 days of comparable coverage."}
                </AnalysisHelp>{!empty && <ShareButton target="snapshot" />}</h2>
                <time className="panel-date" dateTime={date}>{formatDay(date)}</time>
              </div>
              {mood ? <div className="analysis-distribution">
                <div className="mood-strip" aria-hidden="true">
                  {tones.map(t => <i key={t} className={t} style={{ width: mood[t] + "%" }} />)}
                </div>
                <dl>{tones.map(t => <div key={t}><dt><i className={t} />{t}</dt><dd>{mood[t]}%</dd></div>)}</dl>
              </div> : <p>{day.sample ? "Too few opinions to estimate mood." : "No mood data for this day."}</p>}
              {!!day.sample && <div className="sample-line">
                <span>{day.sample.toLocaleString("en-US")} sampled · {sources.length} {sources.length === 1 ? "source" : "sources"}</span>
                {day.partial && <span className="analysis-flag">Partial coverage</span>}
              </div>}
              {date < analysisStart && !empty && <p className="scope-note">Earlier Telegram coverage · Excluded from trends</p>}
            </section>
            <section className="analysis-panel">
              <div className="analysis-heading">
                <h2>Hot Topics<AnalysisHelp label="About Hot Topics" href="/?view=methodology#topics">
                  Arrows compare ranks with the previous UTC day. New topics were outside its top five.
                  Open a linked topic for source material.
                </AnalysisHelp></h2>
                <time className="panel-date" dateTime={date}>{formatDay(date)}</time>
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
                    {day.previousAvailable && <small data-up={delta !== null && delta > 0}>{delta === null ? "New" : delta === 0 ? "–" : (delta > 0 ? "↑ " : "↓ ") + Math.abs(delta)}</small>}
                  </li>;
                })}
              </ol> : <p>No topics were ranked for this day.</p>}
              {day.issueDay && <footer className="analysis-footnote">
                <a className="snapshot-briefing" href={archive.href(day.issueDay)} target="_blank" rel="noopener noreferrer"
                  aria-label={"Read the " + formatDay(date) + " briefing in a new tab"}>Read briefing ↗</a>
              </footer>}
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
      <MoodHistory days={history} selected={date} select={select} />
      {topic && <TopicDialog topic={topic} onClose={() => open(null)} />}
    </>
  );
}

const reportHints = {
  projects: "Search by name or alias. Each post, reply or daily Telegram summary counts once per project. Totals cover all sources, even when you filter the list. Gaps in collection can lower the counts.",
  forum: "Search replies, topics or authors. Replies count from the next UTC day after a topic opens. Author replies come from the person who started the topic. Totals above the search cover the full period.",
  watch: "Dates show the latest update. Open an item for its timeline and sources. Search covers past updates.",
  daily: "Sort by a column or open a date to read its briefing. Bars share a scale within each column. A dash means no data.",
};

export function Analysis({ issues, activity, items, available, redditSearchedDays, xLoading, redditLoading, forumLoading }: {
  issues: readonly PublishedDiscussionSummary[];
  activity: DeveloperActivitySnapshot | null;
  items: readonly Topic[];
  available: readonly SourceId[];
  xLoading: boolean;
  redditLoading: boolean;
  redditSearchedDays?: readonly string[];
  forumLoading: boolean;
}) {
  const { report } = useAnalysisControls();
  const days = analysisWindowDays;
  const end = issues[0]?.windowStart.slice(0, 10);
  if (!end) return <section className="analysis"><h1>Analysis</h1><p>No daily data is available yet.</p></section>;
  const dates = reportingDates(end, days);
  const startLabel = formatDay(dates[0]);
  const sameYear = dates[0].slice(0, 4) === end.slice(0, 4);
  const history = analysisDays(issues);
  const partialTelegram = issues.filter(issue =>
    issue.sentiment?.gaps.some(gap => gap.startsWith("telegram:"))).map(issue => issue.windowStart.slice(0, 10));
  const sources = [...available];
  if (telegramSummaries.some(summary => summary.date === end)) sources.push("telegram");
  const loading = xLoading || redditLoading || forumLoading;
  const period = { end, days, issues, items, loading, available: sources, partialTelegram, redditSearchedDays } as const;
  return (
    <AnalysisSharing start={dates[0]} end={end} loading={loading}>
    <div className={report ? "analysis analysis-report" : "analysis analysis-overview"}>
      <header className="analysis-header">
        <h1 tabIndex={-1}>{report ? reports[report] : "Analysis"}
          {report && <AnalysisHelp label={"About " + reports[report]} href="/?view=methodology#analysis">
            {reportHints[report]}
          </AnalysisHelp>}
        </h1>
        <div className="analysis-window">
          <span>{days} days · UTC</span>
          <time dateTime={end}>{report && sameYear ? startLabel.split(",")[0] : startLabel} – {formatDay(end)}</time>
        </div>
        <div className="analysis-actions">
          {!report && <ShareButton target="overview" />}
          <ReportNav report={report} />
        </div>
      </header>
      {report === "projects" ? <ProjectSpotlight {...period} expanded />
        : report === "forum" ? <ForumFollowUps {...period} loading={forumLoading} expanded />
        : report === "watch" ? <QuestionTracker issues={issues} expanded />
        : report === "daily" ? <DailyFigures {...period} history={history} />
        : <>
          <DailyOverview issues={issues} history={history} dates={dates}>
            {(selected, select, jump) => <DiscussionActivity {...period} selected={selected} select={select} jump={jump}
              pending={{ x: xLoading, "nervos-talk": forumLoading, reddit: redditLoading }} />}
          </DailyOverview>
          <div className="analysis-sections">
            <div className="analysis-columns" role="group" aria-label="Community">
              <EcosystemBreakdown issues={issues} dates={dates} />
              <CommunityParticipation {...period} />
            </div>
            <div className="analysis-columns" role="group" aria-label="Projects">
              <ProjectSpotlight {...period} />
              <DeveloperMomentum activity={activity} />
            </div>
            <div className="analysis-columns" role="group" aria-label="Follow-ups">
              <ForumFollowUps {...period} loading={forumLoading} />
              <QuestionTracker issues={issues} />
            </div>
            <PriceSentiment dates={dates} history={history} />
          </div>
        </>}
      <footer className="report-end">
        <Link href="/?view=methodology#analysis">How we calculate these figures ↗</Link>
      </footer>
    </div>
    </AnalysisSharing>
  );
}
