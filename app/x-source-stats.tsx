import "./x-source-stats.css";

type Counts = { last24Hours: number; last7Days: number; last30Days: number };

type XSourceStatsProps = {
  counts: Counts | null;
  countsArePartial?: boolean;
  countsAsOf?: string | null;
  lastCollectedAt: string | null;
  now: number | null;
};

const windows = [
  { key: "last24Hours", label: "Past 24h" },
  { key: "last7Days", label: "Past 7d" },
  { key: "last30Days", label: "Past 30d" },
] as const;

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const beijingOffset = 8 * hour;
const timeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const countFormat = new Intl.NumberFormat("en-US");

function nextCollectionAt(now: number | null): number | null {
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

function CollectionTime({ date }: { date: Date | null }) {
  return date ? <time dateTime={date.toISOString()}>{timeFormat.format(date)}</time> : <Unavailable />;
}

export function XSourceStats({ counts, countsArePartial, countsAsOf, lastCollectedAt, now }: XSourceStatsProps) {
  const counted = dateAt(countsAsOf);
  const last = dateAt(lastCollectedAt);
  const next = dateAt(nextCollectionAt(now));

  return (
    <span className="x-source-stats">
      <span className="x-source-stats-counts">
        {windows.map(({ key, label }) => {
          const count = counts?.[key];
          return (
            <span className="x-source-stats-count" key={key}>
              <span className="x-source-stats-label">{label}</span>
              <span className="x-source-stats-number">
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
        <span className="x-source-stats-counted">
          Counted as of <CollectionTime date={counted} />
        </span>
      )}
      <span className="x-source-stats-timing">
        <span className="x-source-stats-time-row">
          <span>Last collection</span>
          <span className="x-source-stats-time-value"><CollectionTime date={last} /></span>
        </span>
        <span className="x-source-stats-time-row">
          <span>Next collection</span>
          <span className="x-source-stats-time-value"><CollectionTime date={next} /></span>
        </span>
      </span>
    </span>
  );
}
