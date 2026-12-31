import { runRedditSearches } from "./reddit-collection";

const queries = [
  { scope: "community", q: "site:reddit.com/r/NervosNetwork/comments/" },
  { scope: "ecosystem", q: 'site:reddit.com ("Nervos" OR "CKB")' },
  { scope: "fiber", q: 'site:reddit.com "Fiber Network" ("CKB" OR "Nervos")' },
] as const;

async function request(apiKey: string, params?: Record<string, string>) {
  // Both endpoints require a query credential. Never log the URL, response
  // or underlying exception (the account response also contains the key).
  const endpoint = new URL(params ? "https://serpapi.com/search.json" : "https://serpapi.com/account");
  endpoint.search = new URLSearchParams({ ...params, api_key: apiKey }).toString();
  // Searches run in parallel. Leave time in the 45s route for the account
  // check (6s) and three storage operations (4s each). Never spend a second
  // credit on a slow search. Its window remains open for the next pass.
  const signal = AbortSignal.timeout(params ? 20_000 : 6_000);
  function fail(error: unknown): never {
    if (signal.aborted || (error instanceof Error && error.name === "TimeoutError")) {
      throw new DOMException("SerpApi deadline exceeded.", "TimeoutError");
    }
    throw new Error("SerpApi request failed.");
  }
  const response = await fetch(endpoint.href, {
    redirect: "error", cache: "no-store", signal,
  }).catch(fail);
  if (response.status === 429) return null;
  if (!response.ok) throw new Error(`SerpApi returned HTTP ${response.status}.`);
  const data = await response.json().catch(error => {
    if (error instanceof SyntaxError && !signal.aborted) return null;
    return fail(error);
  });
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid SerpApi response.");
  return data;
}

function allowance(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid SerpApi allowance.");
  }
  return value;
}

export async function readSerpApiBudget(apiKey: string) {
  const account = await request(apiKey);
  if (!account) return 0;
  if (account.error || account.account_status !== "Active" || account.plan_monthly_price !== 0 ||
    !(account.plan_id === "free" || /^free(?: plan)?$/i.test(account.plan_name))) {
    throw new Error("SerpApi free plan could not be verified.");
  }
  // Never consume extra credits, including those on an otherwise free plan.
  return Math.max(0, Math.min(queries.length, allowance(account.plan_searches_left),
    allowance(account.total_searches_left),
    allowance(account.account_rate_limit_per_hour) - allowance(account.this_hour_searches)));
}

function googleDate(isoDay: string) {
  const [year, month, day] = isoDay.split("-");
  return `${month}/${day}/${year}`;
}

// Do not guess a UTC publication day from “yesterday”, “3 days ago”, etc.
function absoluteDate(value: unknown) {
  if (typeof value !== "string") return null;
  const date = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  const match = /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?) (\d{1,2}), (\d{4})$/i.exec(date);
  if (!match) return null;
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = months.indexOf(match[1].slice(0, 3).toLowerCase()) + 1;
  return `${match[3]}-${String(month).padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

export async function searchSerpApiReddit(apiKey: string, now: number, days: number) {
  const budget = await readSerpApiBudget(apiKey);
  const end = googleDate(new Date(now).toISOString().slice(0, 10));
  return runRedditSearches(queries, now, days, budget, async ({ q }, start) => {
    const data = await request(apiKey, {
      engine: "google", q, hl: "en", gl: "us", tbs: `cdr:1,cd_min:${googleDate(start)},cd_max:${end}`,
    });
    if (!data) return null;
    if (data.search_metadata?.status !== "Success") throw new Error("SerpApi search incomplete.");
    if (data.error === "Google hasn't returned any results for this query.") return [];
    if (data.error || !Array.isArray(data.organic_results)) throw new Error("Invalid SerpApi results.");
    return data.organic_results.map((row: Record<string, unknown>) => ({
      url: row?.link, title: row?.title, content: row?.snippet, published_date: absoluteDate(row?.date),
    }));
  });
}
