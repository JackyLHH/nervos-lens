import marketData from "../data/edition-markets.json";
import { briefingReportingDay } from "./daily-briefing-date";
import { dailyChange, previousMarketDay } from "./market-change";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import { telegramSummaries } from "./today-content";

const history = "https://www.coingecko.com/en/coins/nervos-network/historical_data";
const hashRate = "https://explorer.nervos.org/charts/hash-rate";
const markets: Record<string, { closeUsd: number | null; marketCapUsd: number | null; hashRatePhs: number | null }> = marketData;

export const digestTitle = "Ecosystem Digest";
export const telegramSummaryTitle = "Telegram Summary";

export function editionMarket(day: string) {
  return markets[day] ?? null;
}

export function editionFigures(day: string) {
  const row = editionMarket(day);
  const previous = markets[previousMarketDay(day)];
  return [
    { label: "PRICE", value: row?.closeUsd ? "$" + row.closeUsd.toFixed(5) : "—",
      change: dailyChange(row?.closeUsd, previous?.closeUsd),
      source: history, description: "CKB closing price in USD · CoinGecko (UTC)" },
    { label: "MARKET CAP", value: row?.marketCapUsd ? "$" + (row.marketCapUsd / 1_000_000).toFixed(1) + "M" : "—",
      change: dailyChange(row?.marketCapUsd, previous?.marketCapUsd),
      source: history, description: "CKB market cap in USD · CoinGecko (UTC)" },
    { label: "HASH RATE", value: row?.hashRatePhs ? row.hashRatePhs.toFixed(2) + " PH/S" : "—",
      change: dailyChange(row?.hashRatePhs, previous?.hashRatePhs),
      source: hashRate, description: "Average mining hash rate · CKB Explorer (UTC+8)" },
  ];
}

// An archive URL uses the end of the window. The asset and displayed date
// use the beginning. The home Telegram section can be newer or older.
export function editionFiles(issue: PublishedDiscussionSummary, home: boolean) {
  const day = briefingReportingDay(issue);
  const differentTelegram = home && telegramSummaries.length > 0 && telegramSummaries[0].date !== day;
  const name = "Nervos-Today-" + day;
  const base = "/editions/" + name + (differentTelegram ? "-home" : "");
  const routeDay = issue.windowEnd.slice(0, 10);
  return {
    day, name, home, pdf: base + ".pdf", jpg: base + ".jpg",
    markdown: "/api/briefings?day=" + routeDay + (home ? "&edition=home" : ""),
    print: base + "-print.jpg",
    permalink: "/?view=digest&day=" + routeDay,
  };
}

export type EditionFiles = ReturnType<typeof editionFiles>;
