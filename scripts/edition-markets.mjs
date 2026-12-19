import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";
import { discussionDayMs } from "../lib/discussion-window.ts";
import { previousMarketDay } from "../lib/market-change.ts";

const marketEndpoint = "https://api.coingecko.com/api/v3/coins/nervos-network/market_chart?vs_currency=usd&interval=daily";
const hashEndpoint = "https://mainnet-api.explorer.nervos.org/api/v1/daily_statistics/avg_hash_rate";

function positive(value) {
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function marketDays(archive) {
  // An issue may be the oldest retained edition or follow a gap in publication.
  const days = new Set();
  for (const issue of archive.issues ?? [archive]) {
    const day = issue.windowStart.slice(0, 10);
    days.add(day);
    days.add(previousMarketDay(day));
  }
  return [...days].sort();
}

// Fill every chart date, even if the archive is new or skips a publication.
// Only the edition comparisons can add a date before the chart starts.
export function analysisMarketDays(archive) {
  const days = marketDays(archive);
  const latest = days.at(-1);
  if (!latest) return [];
  const chart = Array.from({ length: discussionSummaryArchiveDays }, (_, i) =>
    new Date(Date.parse(latest) - i * discussionDayMs).toISOString().slice(0, 10));
  return [...new Set([...days, ...chart])].sort();
}

// A rolling CoinGecko request can begin after midnight. Include the opening
// market cap on the oldest comparison date, even when publication is late.
export function marketLookback(firstDay, now = Date.now()) {
  return Math.floor((now - Date.parse(firstDay)) / discussionDayMs) + 1;
}

export function matchFigures(day, chart, statistics, previous = {}) {
  // CoinGecko's table uses the opening market cap and the *closing* price.
  // Only take exact UTC boundaries, never the extra intraday point.
  const opening = Date.parse(day + "T00:00:00Z");
  const closing = opening + 86_400_000;
  const at = (series, instant) => positive(series?.find?.(row => row?.[0] === instant)?.[1]);
  // Explorer stores the start of each statistical day in UTC+8 and reports H/ms.
  const startSeconds = Date.parse(day + "T00:00:00+08:00") / 1000;
  const hash = statistics?.data?.find?.(row => Number(row?.attributes?.created_at_unixtimestamp) === startSeconds);
  return {
    closeUsd: at(chart?.prices, closing) ?? positive(previous.closeUsd),
    marketCapUsd: at(chart?.market_caps, opening) ?? positive(previous.marketCapUsd),
    hashRatePhs: positive(Number(hash?.attributes?.avg_hash_rate) / 1e12) ?? positive(previous.hashRatePhs),
  };
}

async function load(url, headers) {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    return await response.json();
  } catch (err) {
    console.warn(new URL(url).hostname, err.message, "Using only existing figures for the same date.");
    return null;
  }
}

export async function collectMarkets(refresh = false) {
  const file = new URL("../data/edition-markets.json", import.meta.url);
  const saved = JSON.parse(await readFile(file, "utf8"));
  const archive = JSON.parse(await readFile(new URL("../data/discussion-summary.json", import.meta.url), "utf8"));
  const days = analysisMarketDays(archive);
  const editionDates = new Set(marketDays(archive));
  const missing = key => refresh || days.some(day =>
    (key === "closeUsd" || editionDates.has(day)) && !positive(saved[day]?.[key]));
  const [chart, statistics] = await Promise.all([
    days.length && (missing("closeUsd") || missing("marketCapUsd"))
      ? load(marketEndpoint + "&days=" + marketLookback(days[0]), { Accept: "application/json" }) : null,
    missing("hashRatePhs") ? load(hashEndpoint, {
      Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json",
    }) : null,
  ]);
  const snapshot = Object.fromEntries(days.map(day => [day, matchFigures(day, chart, statistics, saved[day])]));
  for (const [day, row] of Object.entries(snapshot)) {
    const absent = Object.keys(row).filter(key => (key === "closeUsd" || editionDates.has(day)) && row[key] === null);
    if (absent.length) console.warn(day, "Missing figures:", absent.join(", "));
  }
  if (JSON.stringify(snapshot) !== JSON.stringify(saved)) {
    await writeFile(file, JSON.stringify(snapshot, null, 2) + "\n");
  }
  return snapshot;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.table(await collectMarkets(true));
}
