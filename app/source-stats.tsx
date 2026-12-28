"use client";

import { telegramSummaryUpdatedAt, telegramWindowParticipants } from "../data/telegram-daily-summaries";
import { telegramSummaries } from "../lib/today-content";
import type { SourceId } from "../lib/briefing";
import { telegramCardStats } from "../lib/telegram-feed";
import { AnalysisHelp } from "./analysis-help";
import { useLocalTimeFormatter } from "./local-time";
import "./source-stats.css";

export type CollectionCounts = { last24Hours: number; last7Days: number; last30Days: number };

type SourceStatsProps = {
  unit?: "posts" | "threads" | "messages";
  counts: CollectionCounts | null;
  talkReplies?: CollectionCounts | null;
  telegram?: ReturnType<typeof telegramCardStats>;
  countsArePartial?: boolean;
  countsAsOf?: string | null;
  lastCollectedAt: string | null;
  lastCollectedLabel?: string;
  nextCollectedAt?: number | null;
  nextCollectedLabel?: string;
};

const windows = [
  { key: "last24Hours", label: "24h" },
  { key: "last7Days", label: "7d" },
  { key: "last30Days", label: "30d" },
] as const;

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const beijingOffset = 8 * hour;
const timeOptions: Intl.DateTimeFormatOptions = {
  month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const countFormat = new Intl.NumberFormat("en-US");

function nextXCollectionAt(now: number | null): number | null {
  if (now === null || !Number.isFinite(now)) return null;
  const midnight = Math.floor((now + beijingOffset) / day) * day - beijingOffset;
  const morning = midnight + 8 * hour;
  const evening = midnight + 20 * hour;

  if (now < morning) return morning;
  if (now < evening) return evening;
  return morning + day;
}

function dateAt(value: string | number | null | undefined): Date | null {
  if (value == null) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function Unavailable() {
  return <><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></>;
}

export function PlatformIcon({ source }: { source: SourceId }) {
  return (
    <svg aria-hidden="true" className="platform-icon" width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
      {source === "x" && (
        <path fillRule="evenodd" d="M2 2h6.4l5 6.8L19.3 2h2.2l-7.1 8.1L22.8 22h-6.4l-5.7-7.8L4 22H1.7l8-9.1zM5 3.6l12.2 16.8h2.5L7.5 3.6z" />
      )}
      {source === "nervos-talk" && (
        <path fillRule="evenodd" d="M2 12a10 10 0 1 1 10 10H2zm3 0a7 7 0 1 0 3-5.75L4.4 5.4l1.1 3.96A7 7 0 0 0 5 12Z" />
      )}
      {source === "reddit" && (
        <>
          <path d="M12 8l1.3-5 4.4.94" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinejoin="round" />
          <circle cx="19" cy="4.2" r="2.2" />
          <path fillRule="evenodd" d="M4.8 9.6a12 12 0 0 1 14.4 0 2.8 2.8 0 1 1 2.4 5.05C21.5 18.64 17.26 22 12 22s-9.5-3.36-9.6-7.35a2.8 2.8 0 1 1 2.4-5.05Zm2 4a1.55 1.55 0 1 0 3.1 0 1.55 1.55 0 0 0-3.1 0Zm7.3 0a1.55 1.55 0 1 0 3.1 0 1.55 1.55 0 0 0-3.1 0ZM8 17.7c1.9 2.1 6.1 2.1 8 0l-.9-.9c-1.46 1.47-4.74 1.47-6.2 0Z" />
        </>
      )}
      {source === "telegram" && (
        <path fillRule="evenodd" d="M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22ZM5.45 11.6l12.2-4.82c.73-.24 1 .12.9.8l-2.1 9.75c-.14.63-.58.83-1.13.48l-5.02-3.57c-.5-.37-.48-.77-.02-1.2l4.54-4.07c.36-.35.2-.56-.2-.3l-6.11 3.94a1.24 1.24 0 0 1-1.05.14l-2-.64c-.76-.23-.76-.35-.01-.51Z" />
      )}
    </svg>
  );
}

function CollectionTime({ date, timeFormat }: { date: Date | null; timeFormat: Intl.DateTimeFormat }) {
  if (!date) return <Unavailable />;
  // Server and browser locale data can join the same date and time with “,” or “at”.
  const { month, day, hour, minute } = Object.fromEntries(timeFormat.formatToParts(date).map(p => [p.type, p.value]));
  return <time dateTime={date.toISOString()}>{month} {day}, {hour}:{minute}</time>;
}

function TimeLabel({ label }: { label: string }) {
  return (
    <span title={label}>
      <span className="source-full-time-label">{label}</span>
      <span className="source-short-time-label" aria-hidden="true">{label.split(" ")[0]}</span>
    </span>
  );
}

function Count({ value, partial }: { value?: number; partial?: boolean }) {
  if (value === undefined || !Number.isSafeInteger(value) || value < 0) return <Unavailable />;
  return (
    <>
      {partial && <span className="sr-only">At least </span>}
      {countFormat.format(value)}
      {partial && <span aria-hidden="true">+</span>}
    </>
  );
}

export function SourceStats({
  counts, talkReplies, telegram, countsArePartial, countsAsOf, lastCollectedAt, unit = "posts",
  lastCollectedLabel = "Last collection", nextCollectedAt, nextCollectedLabel = "Next collection",
}: SourceStatsProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const counted = dateAt(countsAsOf);
  const last = dateAt(lastCollectedAt);
  const next = dateAt(nextCollectedAt);
  const talk = talkReplies !== undefined;

  return (
    <span className="source-stats">
      <span className={`source-stats-counts${talk ? " talk-counts" : telegram ? " telegram-counts" : ""}`}>
        <span className="source-stats-head" aria-hidden="true">
          <span>Past</span>
          {talk ? <><span title="Active topics"><span className="source-active-prefix">Active </span>Topics</span><span>Replies</span></>
            : telegram ? <><span title="Messages"><span className="source-full-unit">Messages</span><span className="source-short-unit">Msgs</span></span><span>Distinct users</span></>
            : <span>{unit}</span>}
        </span>
        {windows.map(({ key, label }) => (
          <span className="source-stats-count" key={key}>
            <span className="source-stats-label"><span className="sr-only">Past </span>{label}</span>
            <span className="source-stats-number">
              <span className="sr-only">{talk ? "Active topics" : unit} </span>
              <Count value={counts?.[key]} partial={countsArePartial} />
            </span>
            {(talk || telegram) && (
              <span className="source-stats-number">
                <span className="sr-only">{telegram ? "Distinct users" : "Replies"} </span>
                <Count value={telegram ? telegram[key].users : talkReplies?.[key]}
                  partial={telegram ? telegram[key].partialDays !== null : countsArePartial} />
                {telegram && telegram[key].partialDays !== null && (
                  <AnalysisHelp label={`About ${label} distinct users`}>
                    <strong>{label} users · {telegram[key].partialDays}d verified</strong><br />
                    The + marks a minimum. Other days may include additional users.
                  </AnalysisHelp>
                )}
              </span>
            )}
          </span>
        ))}
      </span>
      {counts && counted && (
        <span className="source-stats-counted">
          Counted as of <CollectionTime date={counted} timeFormat={timeFormat} />
        </span>
      )}
      <span className="source-stats-timing">
        <span className="source-stats-time-row">
          <TimeLabel label={lastCollectedLabel} />
          <span className="source-stats-time-value"><CollectionTime date={last} timeFormat={timeFormat} /></span>
        </span>
        {nextCollectedAt !== undefined && (
          <span className="source-stats-time-row">
            <TimeLabel label={nextCollectedLabel} />
            <span className="source-stats-time-value"><CollectionTime date={next} timeFormat={timeFormat} /></span>
          </span>
        )}
      </span>
    </span>
  );
}

export function XSourceStats({ now, ...props }: Omit<SourceStatsProps, "nextCollectedAt"> & {
  now: number | null;
}) {
  return <SourceStats {...props} nextCollectedAt={nextXCollectionAt(now)} />;
}

const telegram = telegramCardStats(telegramSummaries, telegramWindowParticipants);
const telegramCounts = telegramSummaries.length ? {
  last24Hours: telegram.last24Hours.messages,
  last7Days: telegram.last7Days.messages,
  last30Days: telegram.last30Days.messages,
} : null;

export function TelegramSourceStats({ now }: { now: number | null }) {
  const nextExport = now === null ? null : (Math.floor(now / day) + 1) * day;
  return (
    <SourceStats unit="messages" counts={telegramCounts} telegram={telegram} lastCollectedAt={telegramSummaryUpdatedAt}
      lastCollectedLabel="Last summary" nextCollectedAt={nextExport} />
  );
}
