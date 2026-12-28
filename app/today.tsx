import Image from "next/image";
import { MarketFigure } from "./market-figure";
import { SentimentColumn } from "./sentiment-column";
import { FollowUps } from "./discussion-notes";
import { discussionContext, type DiscussionContext, type IssueThread } from "../lib/discussion-notes";
import { DeveloperActivity } from "./developer-activity";
import type { DeveloperActivitySnapshot } from "../lib/developer-activity";
import { Fragment, type CSSProperties } from "react";
import { balanceDigest, type DigestLayout } from "../lib/digest-layout";
import { digestTitle, editionFigures } from "../lib/edition";
import { editionArtworkPath } from "../lib/edition-artwork";
import { briefingReportingDay, formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { siteOrigin } from "../lib/site-origins";
import { briefingHighlightGroups, formatSummaryGeneratedTime, getTodayContent, telegramSummaries } from "../lib/today-content";
import { TelegramSummarySection } from "./telegram-summary";
import "./today.css";

type Highlight = PublishedDiscussionSummary["highlights"][number];
type TodayOverviewProps = {
  issues: readonly PublishedDiscussionSummary[];
  activity: DeveloperActivitySnapshot | null;
};

const plates = {
  network: { src: "/press/ckb-full-nodes.png", alt: "Dotted paths connect nodes around an engraved globe, with one CKB node in vermilion." },
  quantum: { src: "/press/ckb-signing-gear.png", alt: "A vermilion gear meshes with the inner workings of an engraved padlock." },
  fiber: { src: "/press/fiber-payment-channel.png", alt: "A vermilion payment travels through a braided channel between two Fiber nodes." },
};

// Preserve the original leads for editions published before daily artwork.
const covers: Record<string, { source: string; headline: string; plate: keyof typeof plates }> = {
  "2026-12-16": {
    source: "https://x.com/nervosnetwork/status/2133171447086604538",
    headline: "Mapping CKB’s global network of 650+ nodes", plate: "network",
  },
  "2026-12-15": {
    source: "https://x.com/ckba_build/status/2132857574856749062",
    headline: "A post-quantum option for CKB holders", plate: "quantum",
  },
  "2026-12-14": {
    source: "https://x.com/shelleymaeph/status/2132296736844722309",
    headline: "A $20,000 challenge for Fiber builders", plate: "fiber",
  },
};

function matchingPlate(item: Highlight) {
  const story = `${item.title ?? ""} ${item.detail}`;
  if (/\b(?:post[- ]quantum|quantum purse|sphincs)\b/i.test(story)) return plates.quantum;
  if (/\b(?:fiber (?:network|hackathon|payments?|channels?|nodes?|protocol)|payment channels?)\b/i.test(story)) return plates.fiber;
  return plates.network;
}

export function editionLead(summary: PublishedDiscussionSummary) {
  if (summary.cover && summary.highlights[0]) {
    const { headline, alt } = summary.cover;
    return { item: summary.highlights[0], headline, plate: { src: editionArtworkPath(summary.windowStart), alt } };
  }
  const cover = covers[briefingReportingDay(summary)];
  const selected = cover && summary.highlights.find(item => item.urls.includes(cover.source));
  const item = selected || summary.highlights[0];
  if (!item) return null;
  const headline = selected ? cover.headline : item.title || item.category || "Around the Nervos network";
  return { item, headline, plate: selected ? plates[cover.plate] : matchingPlate(item) };
}

export function Story({ item }: { item: Pick<Highlight, "title" | "detail" | "urls"> & { sourceLabels?: string[] } }) {
  const { title, detail, urls } = item;
  return (
    <p>
      {detail}{" "}
      <span className="story-links">
        {urls.map((url, index) => {
          const { hostname } = new URL(url);
          const label = item.sourceLabels?.[index] ?? (hostname === "talk.nervos.org" ? "Nervos Talk"
            : hostname.endsWith("reddit.com") ? "Reddit" : "X");
          const source = `${label} source${urls.length > 1 ? " " + (index + 1) : ""}`;
          return (
            <Fragment key={url}>
              {index > 0 && " "}
              <a className="today-summary-source" href={url} target="_blank" rel="noopener noreferrer"
                aria-label={title ? `${source} for ${title}` : source}>{label}<span className="source-arrow" aria-hidden="true" /></a>
            </Fragment>
          );
        })}
      </span>
    </p>
  );
}

export function SummaryItems({ highlights }: { highlights: Highlight[] }) {
  return (
    <ul className="today-summary-items" role="list">
      {highlights.map((item, index) => (
        <li key={`${index}:${item.urls[0]}`}><Story item={item} /></li>
      ))}
    </ul>
  );
}

export function Nameplate({ archived, weekly = false }: { archived: boolean; weekly?: boolean }) {
  const Tag = archived ? "div" : "h1";
  return (
    <div className="today-masthead">
      <p className="masthead-motto">A {weekly ? "weekly" : "daily"} record of the<br /> Nervos ecosystem</p>
      <Tag className="paper-name">Nervos {weekly ? "Weekly" : "Today"}</Tag>
      <span className="edition-stamp" aria-hidden="true" />
    </div>
  );
}

export function Dateline({ reportingDay, generatedAt, weekly, marketFigures }: {
  reportingDay: string; generatedAt: string; weekly?: { period: string; comparisonDay: string };
  marketFigures?: ReturnType<typeof editionFigures>;
}) {
  return (
    <div className="today-summary-metadata" aria-label="Briefing details">
      <div>
        <span>Reporting window (UTC)</span>{" "}
        <time dateTime={reportingDay}>{weekly?.period ?? formatBriefingDate(reportingDay)}</time>
      </div>
      <div className="edition-markets" role="group" aria-label="CKB market and network">
        {(marketFigures ?? editionFigures(reportingDay, weekly?.comparisonDay)).map((figure, index) => (
          <Fragment key={figure.label}>
            {index > 0 && <b aria-hidden="true" />}
            <MarketFigure day={reportingDay} figure={figure} comparisonDay={weekly?.comparisonDay} newTab />
          </Fragment>
        ))}
      </div>
      <div>
        <span>Generated (UTC)</span>{" "}
        <time dateTime={generatedAt}>{formatSummaryGeneratedTime(generatedAt)}</time>
      </div>
    </div>
  );
}

const sectionNumber = (index: number) => String(index + 1).padStart(2, "0");
const printedLayouts: Record<string, DigestLayout> = JSON.parse(process.env.EDITION_DIGEST_LAYOUTS ?? "{}");

export function EcosystemDigest({ highlights, measured }: { highlights: Highlight[]; measured?: DigestLayout }) {
  const groups = briefingHighlightGroups({ highlights });
  // Use the same reading order at every width. Before print measurement,
  // estimate the number of lines, including the heading and item spacing.
  const { columns, split } = measured?.columns.flat().length === groups.length ? measured : balanceDigest({
    50: groups.map(({ highlights: items }) => 3 + items.reduce(
      (lines, item) => lines + Math.ceil(item.detail.length / 55) + 1, 0,
    )),
  });
  return (
    <section className="today-published-summary" aria-labelledby="today-published-summary-title">
      <h2 className="press-heading" id="today-published-summary-title">{digestTitle}</h2>
      {groups.length ? (
        <div className="summary-columns" style={{ "--digest-split": split + "%" } as CSSProperties}>
          {columns.map((indices, side) => (
            <div className="digest-column" key={side}>
              {indices.map((index, row) => {
                const { category, highlights } = groups[index];
                const heading = `today-summary-topic-${index}`;
                return (
                  <section className="today-summary-group" key={category} data-group-index={index} aria-labelledby={heading}>
                    <h3 id={heading} tabIndex={-1}>
                      <span aria-hidden="true">{sectionNumber((side ? columns[0].length : 0) + row)}</span>{category}
                    </h3>
                    <SummaryItems highlights={highlights} />
                  </section>
                );
              })}
            </div>
          ))}
        </div>
      ) : highlights.length ? <SummaryItems highlights={highlights} /> : <p>No highlights for this reporting window.</p>}
    </section>
  );
}

function PublishedSummary({ summary, showHelp, digestLayout, context }: {
  summary: PublishedDiscussionSummary;
  context?: DiscussionContext;
  showHelp: boolean;
  digestLayout?: DigestLayout;
}) {
  const lead = editionLead(summary);
  const remaining = summary.highlights.filter(item => item !== lead?.item);
  return (
    <>
      <Dateline reportingDay={briefingReportingDay(summary)} generatedAt={summary.generatedAt} />
      {(lead || summary.sentiment) && (
        <div className={lead && summary.sentiment ? "front-page with-sentiment" : "front-page single-feature"}>
          {lead && <article className="front-story" id="front-story" tabIndex={-1} aria-labelledby="lead-headline">
            <div className="front-story-kicker">
              <span>Top story</span>
              {lead.item.category !== lead.headline && lead.item.category}
            </div>
            <h2 id="lead-headline">{lead.headline}</h2>
            <div className="lead-plate">
              <Image src={lead.plate.src} alt={lead.plate.alt}
                width={1536} height={1024} sizes="(max-width: 44rem) min(80vw, 21rem), min(29vw, 31rem)" preload />
            </div>
            <Story item={lead.item} />
          </article>}
          {summary.sentiment && <SentimentColumn key={summary.sentiment.end} period={summary.sentiment.today} label="Today" showHelp={showHelp} context={context} />}
        </div>
      )}
      {(remaining.length > 0 || !lead) && (
        <EcosystemDigest highlights={remaining} measured={digestLayout ?? printedLayouts[briefingReportingDay(summary)]} />
      )}
    </>
  );
}

export function PaperFooter() {
  return (
    <footer className="paper-domain">
      <a href={siteOrigin}>
        <svg aria-hidden="true" width="1.1em" height="1.1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <circle cx="12" cy="12" r="10" />
          <ellipse cx="12" cy="12" rx="4.5" ry="10" />
          <path d="M2 12h20" />
        </svg>
        {new URL(siteOrigin).hostname}
      </a>
    </footer>
  );
}

export function TodayContent({ publishedSummary, reportingDay, showHelp = false, activity: liveActivity, digestLayout, liveHomepage = false, issues, printWatch }: {
  publishedSummary: PublishedDiscussionSummary | null;
  issues?: readonly PublishedDiscussionSummary[];
  printWatch?: IssueThread[];
  reportingDay?: string;
  showHelp?: boolean;
  activity?: DeveloperActivitySnapshot | null;
  digestLayout?: DigestLayout;
  liveHomepage?: boolean;
}) {
  const { summary, telegram: matching } = getTodayContent(publishedSummary, reportingDay);
  // Only the live reader follows the latest feeds. Every export and dated
  // reader uses the issue's own board and matching UTC Telegram summary.
  const activity = liveHomepage ? liveActivity : summary?.developerActivity;
  const telegram = liveHomepage ? telegramSummaries[0] : matching;
  const context = summary && issues ? discussionContext(issues, telegramSummaries, briefingReportingDay(summary)) : undefined;
  const telegramSection = telegram && <TelegramSummarySection summary={telegram} showDateLabel />;
  const watch = context?.threads ?? printWatch;
  const community = summary && watch?.length ? (
    <div className="edition-community">
      {telegramSection}
      <FollowUps threads={watch} day={briefingReportingDay(summary)} interactive={!!context} />
    </div>
  ) : telegramSection;
  return (
    <div className="today-content">
      <Nameplate archived={reportingDay !== undefined} />
      {summary ? <PublishedSummary summary={summary} showHelp={showHelp} digestLayout={digestLayout} context={context} />
        : <p className="no-edition">No briefing is available yet.</p>}
      {(activity !== undefined || community) && (
        <div className={activity && community ? "edition-pair" : undefined}>
          {activity !== undefined && <DeveloperActivity snapshot={activity} archived={!liveHomepage} />}
          {community}
        </div>
      )}
      <PaperFooter />
    </div>
  );
}

export function TodayOverview({ issues, activity }: TodayOverviewProps) {
  return (
    <div className="today-overview">
      <TodayContent publishedSummary={issues[0] ?? null} issues={issues} showHelp activity={activity} liveHomepage />
    </div>
  );
}
