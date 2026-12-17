"use client";

import { telegramDailySummaries, telegramSummaryUpdatedAt } from "../data/telegram-daily-summaries";
import { isInDiscussionWindow } from "../lib/discussion-window";
import { useLocalTimeFormatter } from "./local-time";
import "./source-stats.css";

export type CollectionCounts = { last24Hours: number; last7Days: number; last30Days: number };

type SourceStatsProps = {
  counts: CollectionCounts | null;
  countsArePartial?: boolean;
  countsAsOf?: string | null;
  lastCollectedAt: string | null;
  lastCollectedLabel?: string;
  nextCollectedAt?: number | null;
  nextCollectedLabel?: string;
};

const windows = [
  { key: "last24Hours", label: "Past 24h" },
  { key: "last7Days", label: "Past 7d" },
  { key: "last30Days", label: "Past 30d" },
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

function CollectionTime({ date, timeFormat }: { date: Date | null; timeFormat: Intl.DateTimeFormat }) {
  return date ? <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time> : <Unavailable />;
}

export function SourceStats({
  counts, countsArePartial, countsAsOf, lastCollectedAt,
  lastCollectedLabel = "Last collection", nextCollectedAt, nextCollectedLabel = "Next collection",
}: SourceStatsProps) {
  const timeFormat = useLocalTimeFormatter(timeOptions);
  const counted = dateAt(countsAsOf);
  const last = dateAt(lastCollectedAt);
  const next = dateAt(nextCollectedAt);

  return (
    <span className="source-stats">
      <span className="source-stats-counts">
        {windows.map(({ key, label }) => {
          const count = counts?.[key];
          return (
            <span className="source-stats-count" key={key}>
              <span className="source-stats-label">{label}</span>
              <span className="source-stats-number">
                {typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? (
                  <>
                    {countsArePartial && <span className="sr-only">At least </span>}
                    {countFormat.format(count)}
                    {countsArePartial && <span aria-hidden="true">+</span>}
                  </>
                ) : <Unavailable />}
              </span>
            </span>
          );
        })}
      </span>
      {counts && counted && (
        <span className="source-stats-counted">
          Counted as of <CollectionTime date={counted} timeFormat={timeFormat} />
        </span>
      )}
      <span className="source-stats-timing">
        <span className="source-stats-time-row">
          <span>{lastCollectedLabel}</span>
          <span className="source-stats-time-value"><CollectionTime date={last} timeFormat={timeFormat} /></span>
        </span>
        {nextCollectedAt !== undefined && (
          <span className="source-stats-time-row">
            <span>{nextCollectedLabel}</span>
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

const telegramLatestDay = telegramDailySummaries.reduce((latest, { date }) => date > latest ? date : latest, "");
const telegramEndOfDay = Date.parse(telegramLatestDay) + day - 1;
const telegramPast30Days = telegramDailySummaries.filter(({ date }) => isInDiscussionWindow(date, telegramEndOfDay, 30));

function countTelegramMessages(days: number) {
  return telegramPast30Days.reduce((total, { date, messageCount }) =>
    isInDiscussionWindow(date, telegramEndOfDay, days) ? total + messageCount : total, 0);
}

const telegramCounts = telegramLatestDay ? {
  last24Hours: countTelegramMessages(1),
  last7Days: countTelegramMessages(7),
  last30Days: countTelegramMessages(30),
} : null;

export function TelegramSourceStats() {
  return <SourceStats counts={telegramCounts} lastCollectedAt={telegramSummaryUpdatedAt}
    lastCollectedLabel="Last updated" />;
}
