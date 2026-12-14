import { choose, languageTag, type Locale } from "../lib/locale";
import "./x-source-stats.css";

type Counts = { last24Hours: number; last7Days: number; last30Days: number };

type XSourceStatsProps = {
  locale: Locale;
  counts: Counts | null;
  countsArePartial?: boolean;
  countsAsOf?: string | null;
  lastCollectedAt: string | null;
  now: number | null;
};

const windows = [
  { key: "last24Hours", zh: "过去 24 小时", en: "Past 24h" },
  { key: "last7Days", zh: "过去 7 天", en: "Past 7d" },
  { key: "last30Days", zh: "过去 30 天", en: "Past 30d" },
] as const;

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const beijingOffset = 8 * hour;
const timeOptions: Intl.DateTimeFormatOptions = {
  timeZone: "Asia/Shanghai", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
};
const timeFormats = {
  zh: new Intl.DateTimeFormat(languageTag.zh, timeOptions),
  en: new Intl.DateTimeFormat(languageTag.en, timeOptions),
};
const countFormats = {
  zh: new Intl.NumberFormat(languageTag.zh),
  en: new Intl.NumberFormat(languageTag.en),
};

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

function Unavailable({ locale }: { locale: Locale }) {
  return <><span aria-hidden="true">—</span><span className="sr-only">{choose(locale, "暂无数据", "Unavailable")}</span></>;
}

function CollectionTime({ date, locale }: { date: Date | null; locale: Locale }) {
  return date ? <time dateTime={date.toISOString()}>{timeFormats[locale].format(date)}</time> : <Unavailable locale={locale} />;
}

export function XSourceStats({ locale, counts, countsArePartial, countsAsOf, lastCollectedAt, now }: XSourceStatsProps) {
  const counted = dateAt(countsAsOf);
  const last = dateAt(lastCollectedAt);
  const next = dateAt(nextCollectionAt(now));

  return (
    <span className="x-source-stats">
      <span className="x-source-stats-counts">
        {windows.map(({ key, zh, en }) => {
          const count = counts?.[key];
          return (
            <span className="x-source-stats-count" key={key}>
              <span className="x-source-stats-label">{choose(locale, zh, en)}</span>
              <span className="x-source-stats-number">
                {typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? (
                  <>
                    {countsArePartial && <span className="sr-only">{choose(locale, "至少", "At least")} </span>}
                    {countFormats[locale].format(count)}
                    {countsArePartial && <span aria-hidden="true">+</span>}
                  </>
                ) : <Unavailable locale={locale} />}
              </span>
            </span>
          );
        })}
      </span>
      {counts && counted && (
        <span className="x-source-stats-counted">
          {choose(locale, "统计截至", "Counted as of")} <CollectionTime date={counted} locale={locale} />
        </span>
      )}
      <span className="x-source-stats-timing">
        <span className="x-source-stats-time-row">
          <span>{choose(locale, "最近采集", "Last collection")}</span>
          <span className="x-source-stats-time-value"><CollectionTime date={last} locale={locale} /></span>
        </span>
        <span className="x-source-stats-time-row">
          <span>{choose(locale, "下次采集", "Next collection")}</span>
          <span className="x-source-stats-time-value"><CollectionTime date={next} locale={locale} /></span>
        </span>
      </span>
    </span>
  );
}
