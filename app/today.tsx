import Image from "next/image";
import Link from "next/link";
import { Fragment } from "react";
import { digestTitle, editionFigures, telegramSummaryTitle } from "../lib/edition";
import { editionArtworkPath } from "../lib/edition-artwork";
import { briefingReportingDay, formatBriefingDate } from "../lib/daily-briefing-date";
import type { PublishedDiscussionSummary } from "../lib/discussion-summary";
import { siteOrigin } from "../lib/site-origins";
import { briefingHighlightGroups, formatSummaryGeneratedTime, getTodayContent } from "../lib/today-content";
import { TelegramSummarySection } from "./telegram-summary";
import "./today.css";

type Highlight = PublishedDiscussionSummary["highlights"][number];
type TodayOverviewProps = {
  publishedSummary?: PublishedDiscussionSummary | null;
  onOpenFeed: () => void;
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

function Story({ item }: { item: Highlight }) {
  const { title, detail, urls } = item;
  return (
    <p>
      {detail}{" "}
      <span className="story-links">
        {urls.map((url, index) => {
          const { hostname } = new URL(url);
          const label = hostname === "talk.nervos.org" ? "Nervos Talk"
            : hostname.endsWith("reddit.com") ? "Reddit" : "X";
          const source = `${label} source${urls.length > 1 ? " " + (index + 1) : ""}`;
          return (
            <Fragment key={url}>
              {index > 0 && " "}
              <a className="today-summary-source" href={url} target="_blank" rel="noopener noreferrer"
                aria-label={title ? `${source} for ${title}` : source}>{label}<span aria-hidden="true">↗</span></a>
            </Fragment>
          );
        })}
      </span>
    </p>
  );
}

function SummaryItems({ highlights }: { highlights: Highlight[] }) {
  return (
    <ul className="today-summary-items" role="list">
      {highlights.map((item, index) => (
        <li key={`${index}:${item.urls[0]}`}><Story item={item} /></li>
      ))}
    </ul>
  );
}

function Nameplate({ archived }: { archived: boolean }) {
  const Tag = archived ? "div" : "h1";
  return (
    <div className="today-masthead">
      <p className="masthead-motto">A daily record of the<br /> Nervos ecosystem</p>
      <Tag className="paper-name">Nervos Today</Tag>
      <span className="edition-stamp" aria-hidden="true" />
    </div>
  );
}

function Dateline({ summary }: { summary: PublishedDiscussionSummary }) {
  const reportingDay = briefingReportingDay(summary);
  return (
    <div className="today-summary-metadata" aria-label="Briefing details">
      <div>
        <span>Reporting window (UTC)</span>{" "}
        <time dateTime={reportingDay}>{formatBriefingDate(reportingDay)}</time>
      </div>
      <div className="edition-markets" role="group" aria-label="CKB market and network">
        {editionFigures(reportingDay).map(({ label, value, source, description }, index) => (
          <Fragment key={label}>
            {index > 0 && <b aria-hidden="true">✦</b>}
            <a href={source} target="_blank" rel="noopener noreferrer" title={`${description} · ${reportingDay}`}
              aria-label={`${description}, ${reportingDay}, ${value === "—" ? "unavailable" : value}`}>
              <span>{label}</span>{" "}<strong>{value}</strong>
            </a>
          </Fragment>
        ))}
      </div>
      <div>
        <span>Generated (UTC)</span>{" "}
        <time dateTime={summary.generatedAt}>{formatSummaryGeneratedTime(summary.generatedAt)}</time>
      </div>
    </div>
  );
}

const sectionNumber = (index: number) => String(index + 1).padStart(2, "0");

function PublishedSummary({ summary, hasTelegram, onOpenFeed }: {
  summary: PublishedDiscussionSummary;
  hasTelegram: boolean;
  onOpenFeed?: () => void;
}) {
  const lead = editionLead(summary);
  const groups = briefingHighlightGroups(summary).map(({ category, highlights }) => ({
    category, highlights: highlights.filter(item => item !== lead?.item),
  }));
  const remaining = summary.highlights.filter(item => item !== lead?.item);
  const sections: { label: string; id: string }[] = groups.map(({ category, highlights }, index) => ({
    label: category, id: highlights.length ? `today-summary-topic-${index}` : "front-story",
  }));
  if (groups.length === 0 && remaining.length) sections.push({ label: digestTitle, id: "today-published-summary-title" });
  if (hasTelegram) sections.push({ label: telegramSummaryTitle, id: "today-telegram-title" });

  const browseLabel = <>Browse discussions <span aria-hidden="true">→</span></>;
  return (
    <>
      <Dateline summary={summary} />
      {lead && (
        <div className="front-page">
          <article className="front-story" id="front-story" tabIndex={-1} aria-labelledby="lead-headline">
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
          </article>
          <nav className="today-contents" aria-label="In this briefing">
            {sections.length > 0 && (
              <>
                <h2>In this issue</h2>
                <ol role="list">
                  {sections.map(({ label, id }, index) => (
                    <li key={label}>
                      <a href={`#${id}`}><span aria-hidden="true">{sectionNumber(index)}</span>{label}</a>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {onOpenFeed
              ? <button type="button" className="today-feed-button" onClick={onOpenFeed}>{browseLabel}</button>
              : <Link className="today-feed-button" href="/?view=feed" prefetch={false}>{browseLabel}</Link>}
          </nav>
        </div>
      )}
      {(remaining.length > 0 || !lead) && (
        <section className="today-published-summary" aria-labelledby="today-published-summary-title">
          <h2 className="press-heading" id="today-published-summary-title">{digestTitle}</h2>
          {groups.length ? (
            <div className="summary-columns">
              {groups.map(({ category, highlights }, index) => highlights.length > 0 && (
                <section className="today-summary-group" key={category} aria-labelledby={`today-summary-topic-${index}`}>
                  <h3 id={`today-summary-topic-${index}`} tabIndex={-1}>
                    <span aria-hidden="true">{sectionNumber(index)}</span>{category}
                  </h3>
                  <SummaryItems highlights={highlights} />
                </section>
              ))}
            </div>
          ) : remaining.length ? <SummaryItems highlights={remaining} /> : <p>No highlights for this reporting window.</p>}
        </section>
      )}
    </>
  );
}

export function TodayContent({ publishedSummary, reportingDay, onOpenFeed }: {
  publishedSummary: PublishedDiscussionSummary | null;
  reportingDay?: string;
  onOpenFeed?: () => void;
}) {
  const { summary, telegram } = getTodayContent(publishedSummary, reportingDay);
  return (
    <div className="today-content">
      <Nameplate archived={reportingDay !== undefined} />
      {summary ? <PublishedSummary summary={summary} hasTelegram={telegram !== null} onOpenFeed={onOpenFeed} />
        : <p className="no-edition">No briefing is available yet.</p>}
      {telegram && <TelegramSummarySection summary={telegram} />}
      <div className="paper-end" aria-hidden="true">✦ ✦ ✦</div>
      <footer className="paper-domain">{new URL(siteOrigin).hostname}</footer>
    </div>
  );
}

export function TodayOverview({ publishedSummary = null, onOpenFeed }: TodayOverviewProps) {
  return (
    <div className="today-overview">
      <TodayContent publishedSummary={publishedSummary} onOpenFeed={onOpenFeed} />
    </div>
  );
}
