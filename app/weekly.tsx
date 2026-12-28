import Image from "next/image";
import Link from "next/link";
import { fullArchiveUrl, siteArchiveLimit } from "../lib/briefing-archive";
import { discussionContext, type DiscussionContext } from "../lib/discussion-notes";
import { type DigestLayout } from "../lib/digest-layout";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { telegramSummaries } from "../lib/today-content";
import { weeklyFilesFor, weeklyIssues } from "../lib/weekly";
import { DownloadEdition } from "./press-tools";
import { Dateline, EcosystemDigest, Nameplate, PaperFooter, Story, SummaryItems } from "./today";
import { SentimentColumn } from "./sentiment-column";
import { DeveloperActivity } from "./developer-activity";
import { TelegramSummarySection } from "./telegram-summary";
import "./weekly.css";

const archiveHref = "/?view=digest&edition=weekly";
const githubHref = fullArchiveUrl + "/tree/main/weekly";
const recent = weeklyIssues.slice(0, siteArchiveLimit);
type WeeklyIssue = typeof weeklyIssues[number];

export function selectedWeeklyIssue(weeks: string[]) {
  if (!weeks.length) return recent[0];
  if (weeks.length === 1) return recent.find(issue => issue.end === weeks[0]);
}

export function EditionSwitch({ active, archive = false }: { active: boolean; archive?: boolean }) {
  const daily = archive ? "/?view=digest" : "/";
  const weeklyUrl = archive ? archiveHref : "/?edition=weekly";
  return (
    <nav className="edition-switch" aria-label={archive ? "Archive frequency" : "Briefing frequency"}>
      <Link prefetch={false} scroll={false} href={daily} aria-current={!active ? "page" : undefined}>Daily</Link>
      <Link prefetch={false} scroll={false} href={weeklyUrl} aria-current={active ? "page" : undefined}>Weekly</Link>
    </nav>
  );
}

export function WeeklyOverview({ issue: weekly, issues, layout, archived = false }: {
  issue: WeeklyIssue; issues?: readonly PublishedDiscussionSummary[]; layout?: DigestLayout; archived?: boolean;
}) {
  const { lead, end, sentiment } = weekly;
  // A retained weekly issue can outlive the underlying daily stories.
  const context: DiscussionContext | undefined = !issues ? undefined : weekly.topicDays ? {
    threads: [],
    forTopic: name => weekly.topicDays?.[name.toLowerCase()] ?? [],
  } : discussionContext(issues, telegramSummaries, end);
  const index = archived ? recent.findIndex(issue => issue.end === end) : -1;
  const neighbors = index < 0 ? [] : [recent[index + 1], recent[index - 1]];
  return (
    <div className="today-overview weekly-overview">
      {archived && (
        <header className="digest-header issue-actions">
          <a className="digest-back" href={archiveHref}><span aria-hidden="true">←</span> Back to Archive</a>
          <h1>{weekly.dateline.period} Weekly Briefing</h1>
          <DownloadEdition files={weeklyFilesFor(weekly)} showLabel />
        </header>
      )}
      <div className="today-content weekly-paper">
        <Nameplate archived={archived} weekly />
        <Dateline reportingDay={end} weekly={weekly.dateline} generatedAt={weekly.generatedAt} marketFigures={weekly.marketFigures} />
        <div className="front-page with-sentiment">
          <article className="front-story" id="front-story" aria-labelledby="lead-headline">
            <div className="front-story-kicker"><span>Story of the week</span>{lead.category}</div>
            <h2 id="lead-headline">{lead.headline}</h2>
            <div className="lead-plate">
              <Image src={"/press/weekly-" + end + ".png"} alt={lead.alt} width={1536} height={1024}
                sizes="(max-width: 44rem) min(80vw, 21rem), min(29vw, 31rem)" preload />
            </div>
            <Story item={lead} />
          </article>
          <SentimentColumn period={sentiment} label="This week" showHelp={!!issues} context={context} />
        </div>
        <EcosystemDigest highlights={weekly.highlights} measured={issues ? weekly.layout : layout} />
        <div className="edition-pair">
          <div className="edition-community">
            <TelegramSummarySection showDateLabel week={weekly.dateline.period} summary={{
              date: end, paragraphs: weekly.telegram, messageCount: weekly.messages, participantCount: weekly.participants,
            }} />
          </div>
          <div className="weekly-developer">
            <DeveloperActivity snapshot={weekly.activity} archived />
            {weekly.weekAhead.items.length > 0 && (
              <section className="follow-ups" aria-labelledby="week-ahead">
                <div className="watch-heading"><h2 className="press-heading" id="week-ahead">The Week Ahead</h2></div>
                <p className="ahead-dates">{weekly.weekAhead.period} · UTC</p>
                <SummaryItems highlights={weekly.weekAhead.items} />
              </section>
            )}
          </div>
        </div>
        <p className="weekly-coverage">Weekly sentiment draws on {sentiment.sample} items. {weekly.coverage}</p>
        <PaperFooter />
      </div>
      {neighbors.some(Boolean) && (
        <nav className="issue-neighbors" aria-label="Browse weekly briefings">
          {neighbors.map((neighbor, i) => neighbor && (
            <a key={neighbor.end} href={weeklyFilesFor(neighbor).permalink} rel={i ? "next" : "prev"}>
              <span>{i ? "Newer issue →" : "← Older issue"}</span>
              <time dateTime={neighbor.end}>{neighbor.dateline.period}</time>
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}

export function WeeklyUnavailable() {
  return (
    <p className="digest-unavailable" role="status">
      This weekly issue is unavailable here. <a href={archiveHref}>Browse the Weekly archive</a> or{" "}
      <a href={githubHref}>look for older issues on GitHub ↗</a>.
    </p>
  );
}

export function WeeklyArchive() {
  return (
    <div className="digest-page digest-archive today-overview">
      <title>Weekly Briefing Archive · Nervos Lens</title>
      <header className="digest-header">
        <h1>Weekly Briefing Archive</h1>
        <span className="archive-count">{recent.length} {recent.length === 1 ? "issue" : "issues"} · UTC dates</span>
      </header>
      <p className="archive-note">Each issue covers Monday through Sunday. Open the cover to read or download the week’s newspaper.</p>
      <ul className="digest-issues" aria-label="Weekly briefings" role="list">
        {recent.map((issue, index) => (
          <li key={issue.end}>
            <a href={weeklyFilesFor(issue).permalink} target="_blank" rel="noopener noreferrer">
              <span className="digest-cover">
                <Image src={issue.thumbnail} fill alt="" loading={index === 0 ? "eager" : "lazy"} unoptimized />
              </span>
              <span className="digest-issue-title">
                <small>Issue {String(issue.number).padStart(3, "0")}</small>
                <time dateTime={issue.end}>{issue.dateline.period}</time><span aria-hidden="true">↗</span>
              </span>
              <span className="sr-only">Open weekly briefing in a new tab</span>
            </a>
          </li>
        ))}
        <li>
          <a href={githubHref} target="_blank" rel="noopener noreferrer"
            aria-label="View more weekly briefings on GitHub (opens in a new tab)">
            <span className="digest-cover digest-more">View more</span>
            <span className="digest-issue-title"><small>Full archive</small>GitHub <span aria-hidden="true">↗</span></span>
          </a>
        </li>
      </ul>
    </div>
  );
}
