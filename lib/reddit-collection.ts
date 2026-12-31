import type { Topic } from "./briefing";
import { discussionDayMs, discussionRetentionDays, isInDiscussionWindow } from "./discussion-window";

export type RedditTopic = Topic & { source: "reddit"; subreddit: string };
export const redditCandidateLimit = 20;

const subredditName = "NervosNetwork";
const redditDomains = ["reddit.com", "www.reddit.com", "old.reddit.com", "new.reddit.com", "m.reddit.com"];
const redditThreadPath = /^\/r\/([\w]{2,21})\/comments\/([a-z0-9]{1,13})(?:\/[\w%-]+)?\/?$/i;
const nervosName = /\b(?:nervos\s+network|nervosnetwork)\b/i;
const nervosKeyword = /\bnervos\b|\bcommon\s+knowledge\s+base\b/i;
const ckbKeyword = /\bckb\b/i;
const blockchainContext = /\b(?:blockchain|crypto(?:currency)?|utxo|mainnet|testnet|on[- ]chain|layer[- ](?:1|2)|payment channels?|proof[- ]of[- ]work|token)\b/i;
const fiberNetwork = /\bfiber\s+network\b/i;
const searches = [
  // Give Tavily search terms as well as a site filter. Check the subreddit
  // on the returned link without requiring keywords in the post's title.
  { scope: "community", query: "site:reddit.com/r/NervosNetwork/comments r/NervosNetwork recent Reddit threads" },
  { scope: "nervos", query: "Nervos" },
  { scope: "ckb", query: "CKB crypto" },
  { scope: "fiber", query: '"Fiber Network" CKB' },
] as const;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function threadLink(value: unknown) {
  if (typeof value !== "string") return null;
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || !redditDomains.includes(url.hostname)
    || url.username || url.password || url.port || url.searchParams.has("comment")) return null;
  const match = redditThreadPath.exec(url.pathname);
  if (!match) return null;
  const [, name, postId] = match;
  const subreddit = name.toLowerCase() === subredditName.toLowerCase() ? subredditName : name;
  const id = postId.toLowerCase();
  return { id: `reddit:${id}`, subreddit, url: `https://www.reddit.com/r/${subreddit}/comments/${id}/` };
}

function titleText(value: string, subreddit: string): string {
  const title = value.replace(/\s+/g, " ").trim().replace(/\s+[-–—|]\s+Reddit$/i, "");
  const communitySuffix = title.match(/(?:\s*[:|]\s*|\s+[-–—]\s+)r\/(\w+)$/i);
  const cleaned = communitySuffix?.[1].toLowerCase() === subreddit.toLowerCase()
    ? title.slice(0, communitySuffix.index).trim()
    : title;
  return cleaned.slice(0, 350).trimEnd();
}

function publishedTime(value: unknown): number {
  if (typeof value !== "string") return NaN;
  const date = value.trim();
  const isoDay = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(date)?.[1];
  if (isoDay) {
    const day = new Date(`${isoDay}T00:00:00.000Z`);
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== isoDay) return NaN;
    if (date !== isoDay && !/(?:Z|[+-]\d{2}:?\d{2})$/i.test(date)) return NaN;
  } else {
    const rfc = /^(?:[a-z]{3}, )?((\d{1,2}) [a-z]{3} \d{4}) \d{2}:\d{2}:\d{2} (?:GMT|UTC|[+-]\d{4})$/i.exec(date);
    if (!rfc || new Date(`${rfc[1]} 00:00:00 GMT`).getUTCDate() !== Number(rfc[2])) return NaN;
  }
  return Date.parse(date);
}

type Scope = typeof searches[number]["scope"] | "ecosystem";
function matchesScope(scope: Scope, subreddit: string, text: string): boolean {
  if (scope === "community") return subreddit === subredditName;
  if (scope === "ecosystem") return matchesScope("nervos", subreddit, text) || matchesScope("ckb", subreddit, text);
  if (scope === "fiber") return fiberNetwork.test(text) &&
    (nervosName.test(text) || ckbKeyword.test(text) || nervosKeyword.test(text) && blockchainContext.test(text));
  if (scope === "ckb") return /\$ckb\b/i.test(text) || ckbKeyword.test(text) &&
    (nervosName.test(text) || /\bnervos\b/i.test(text) || blockchainContext.test(text));
  return nervosName.test(text) || nervosKeyword.test(text) && (ckbKeyword.test(text) || blockchainContext.test(text));
}

/** Validate persisted metadata and return only the fields that the public feed uses. */
export function readRedditTopic(value: unknown): RedditTopic | null {
  const item = record(value);
  if (!item || item.source !== "reddit" || typeof item.title !== "string" || typeof item.publishedAt !== "string"
    || item.updatedAt !== item.publishedAt) return null;
  const link = threadLink(item.url);
  const timestamp = publishedTime(item.publishedAt);
  const publishedAtEstimated = item.publishedAtEstimated !== false;
  const publishedAtPrecision = !publishedAtEstimated && item.publishedAtPrecision === "time" ? "time" : "day";
  if (!link || item.id !== link.id || item.subreddit !== link.subreddit || !Number.isFinite(timestamp)
    || (publishedAtPrecision === "day" && timestamp % discussionDayMs !== 0)
    || new Date(timestamp).toISOString() !== item.publishedAt) return null;
  const title = titleText(item.title, link.subreddit);
  if (!title) return null;
  return {
    ...link,
    source: "reddit",
    title,
    publishedAt: item.publishedAt,
    publishedAtPrecision,
    publishedAtEstimated,
    updatedAt: item.publishedAt,
    score: redditMetric(item.score, true),
    replyCount: redditMetric(item.replyCount),
  };
}

function redditMetric(value: unknown, mayBeNegative = false): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && (mayBeNegative || value >= 0) ? value : null;
}

function isTavilyQuotaStatus(status: number): boolean {
  return status === 432 || status === 433;
}

export async function readTavilySearchBudget(apiKey: string): Promise<number> {
  const response = await fetch("https://api.tavily.com/usage", {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(6_000),
  }).catch(() => { throw new Error("The Tavily usage request failed."); });
  if (isTavilyQuotaStatus(response.status)) return 0;
  if (!response.ok) throw new Error(`Tavily usage returned HTTP ${response.status}.`);

  const payload = record(await response.json().catch(() => null));
  const account = record(payload?.account);
  const key = record(payload?.key);
  const plan = account?.current_plan;
  const planLimit = redditMetric(account?.plan_limit);
  const planUsage = redditMetric(account?.plan_usage);
  const keyLimit = key?.limit === null ? Infinity : redditMetric(key?.limit);
  const keyUsage = redditMetric(key?.usage);
  const paygoUsage = redditMetric(account?.paygo_usage ?? 0);
  const paygoLimit = redditMetric(account?.paygo_limit ?? 0);
  if (typeof plan !== "string" || !plan.trim() || planLimit === null || planUsage === null
    || keyLimit === null || keyUsage === null || paygoUsage === null || paygoLimit === null) {
    throw new Error("Tavily returned invalid credit usage.");
  }
  if (plan.trim().toLowerCase() !== "researcher" || paygoUsage > 0 || paygoLimit > 0) {
    throw new Error("Tavily free plan could not be verified.");
  }
  return Math.max(0, Math.min(planLimit - planUsage, keyLimit - keyUsage));
}

async function requestResults(apiKey: string, search: typeof searches[number], startDate: string) {
  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: search.query, search_depth: "basic", topic: "general", max_results: 20,
      include_domains: redditDomains, include_domains_mode: "restrict", start_date: startDate,
      // Keep undated hits for verification. Enforce the date window locally.
      include_published_date: true, filter_by_published_date: false, exact_match: search.scope === "fiber",
      include_raw_content: false, include_answer: false, include_images: false, safe_search: true,
      auto_parameters: false,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => { throw new Error("The Tavily Reddit search request failed."); });
  if (isTavilyQuotaStatus(response.status)) return null;
  if (!response.ok) throw new Error(`Tavily Reddit search returned HTTP ${response.status}.`);
  const payload = record(await response.json().catch(() => null));
  if (!payload || !Array.isArray(payload.results)) throw new Error("Tavily returned an invalid search response.");
  return payload.results as unknown[];
}

export function searchRedditTopics(
  apiKey: string,
  collectedAt: number,
  searchDays: number,
  maxSearches: number,
) {
  return runRedditSearches(searches, collectedAt, searchDays, maxSearches,
    (search, startDate) => requestResults(apiKey, search, startDate));
}

// Each provider maps its own response to the same small set of search fields.
// Keep successful scopes if a sibling request times out or hits its rate limit.
export async function runRedditSearches<T extends { scope: Scope }>(
  queries: readonly T[], collectedAt: number, searchDays: number, maxSearches: number,
  request: (query: T, startDate: string) => Promise<unknown[] | null>,
) {
  if (!Number.isFinite(new Date(collectedAt).getTime()) || !Number.isInteger(searchDays)
    || searchDays < 1 || searchDays > discussionRetentionDays) throw new Error("Invalid Reddit search window.");
  if (!Number.isSafeInteger(maxSearches) || maxSearches < 0) throw new Error("Invalid search budget.");
  const start = Math.floor(collectedAt / discussionDayMs) * discussionDayMs - searchDays * discussionDayMs;
  const startDate = new Date(start).toISOString().slice(0, 10);
  const batches = await Promise.allSettled(queries.slice(0, maxSearches).map(async search => request(search, startDate)));
  const topics = new Map<string, RedditTopic>();
  const undated = new Map<string, string>();
  const excludedIds = new Set<string>();
  let completedSearches = 0, returned = 0, dated = 0;
  const failures = new Set<string>();
  for (const [index, batch] of batches.entries()) {
    const scope = queries[index].scope;
    if (batch.status === "rejected") {
      // Upstream errors can contain a credential-bearing URL. Retain only a
      // known status code or category for the private operator receipt.
      const reason = batch.reason instanceof Error ? batch.reason.message : "";
      const code = /^(?:Tavily Reddit search|SerpApi) returned HTTP (\d{3})\.$/.exec(reason)?.[1];
      const issue = code ? `http-${code}` : batch.reason?.name === "TimeoutError" ? "timeout"
        : /invalid|incomplete/i.test(reason) ? "invalid-response" : "request-failed";
      failures.add(`${scope}:${issue}`);
      continue;
    }
    const results = batch.value;
    if (results === null) continue;
    completedSearches++;
    returned += results.length;
    for (const value of results) {
      const item = record(value);
      if (!item || typeof item.url !== "string" || typeof item.title !== "string") {
        failures.add(`${scope}:invalid-result`);
        continue;
      }
      const timestamp = publishedTime(item.published_date);
      const link = threadLink(item.url);
      if (Number.isFinite(timestamp)) {
        // An undated duplicate must not reintroduce a known stale or future thread.
        if (timestamp < start || timestamp > collectedAt) {
          if (link) excludedIds.add(link.id);
          continue;
        }
        dated++;
      }
      if (!link) continue;
      const title = titleText(item.title, link.subreddit);
      const text = `${title} | ${typeof item.content === "string" ? item.content : ""}`;
      if (/^\[(?:deleted|removed)\]$/i.test(title)) {
        excludedIds.add(link.id);
        continue;
      }
      if (!title || !matchesScope(scope, link.subreddit, text)) continue;
      if (!Number.isFinite(timestamp)) {
        undated.set(link.id, link.url);
        continue;
      }
      // Search dates can reflect a page update. Only web review can verify them.
      const publishedAt = new Date(Math.floor(timestamp / discussionDayMs) * discussionDayMs).toISOString();
      if (!isInDiscussionWindow(publishedAt, collectedAt)) {
        excludedIds.add(link.id);
        continue;
      }
      const existing = topics.get(link.id);
      if (!existing || publishedAt < existing.publishedAt) {
        topics.set(link.id, {
          ...link,
          source: "reddit",
          title,
          publishedAt,
          publishedAtPrecision: "day",
          publishedAtEstimated: true,
          updatedAt: publishedAt,
          replyCount: null,
        });
      }
    }
  }
  const items = [...topics.values()].sort((left, right) =>
    right.publishedAt.localeCompare(left.publishedAt) || left.id.localeCompare(right.id));
  // An in-window date from an unrelated hit cannot disqualify a community
  // candidate. Suppress it only when rejected outright or actually accepted.
  for (const id of excludedIds) undated.delete(id);
  for (const id of topics.keys()) undated.delete(id);
  const candidateUrls = [...undated.values()];
  // A limited budget can omit entire scopes before any request is sent.
  return { items, candidateUrls, excludedIds, failed: failures.size > 0, failures: [...failures],
    exhausted: completedSearches < queries.length, completedSearches, returned, dated };
}

type SearchResult = Awaited<ReturnType<typeof runRedditSearches>>;

export function mergeRedditSearches(retained: RedditTopic[], results: SearchResult[], pending: string[], excluded: ReadonlySet<string> = new Set()) {
  const merged = new Map(retained.map(item => [item.id, item]));
  const found = new Set<string>();
  const matches = new Set<string>();
  let providerMatches = 0;
  for (const { items } of results) {
    for (const item of items) {
      if (excluded.has(item.url.toLowerCase())) continue;
      found.add(item.id);
      matches.add(item.id);
      providerMatches++;
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
  }

  // Resolve all dated matches first. Previously stored posts and duplicates
  // must not consume the per-provider review allowance.
  const queued = new Map<string, string>();
  const prior = new Set(pending);
  const eligible = new Set<string>();
  for (const result of results) {
    let remaining = redditCandidateLimit;
    const urls = [...result.candidateUrls].sort((a, b) => Number(prior.has(a)) - Number(prior.has(b)));
    for (const url of urls) {
      const link = threadLink(url);
      if (!link || excluded.has(link.url.toLowerCase()) || results.some(other => other.excludedIds.has(link.id))) continue;
      providerMatches++;
      matches.add(link.id);
      if (merged.has(link.id) || queued.has(link.id)) continue;
      eligible.add(link.id);
      if (remaining > 0) {
        queued.set(link.id, link.url);
        remaining--;
      }
    }
  }
  return {
    items: [...merged.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)),
    found: found.size, added: merged.size - retained.length, candidateUrls: [...queued.values()],
    counts: {
      uniqueMatches: matches.size, overlapIncludingUndated: providerMatches - matches.size,
      alreadyStored: retained.filter(item => matches.has(item.id)).length,
      queued: queued.size, truncated: eligible.size - queued.size,
    },
  };
}
