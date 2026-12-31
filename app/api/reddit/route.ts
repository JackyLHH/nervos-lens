import { createHash, timingSafeEqual } from "node:crypto";
import { BlobPreconditionFailedError, get, head, put } from "@vercel/blob";
import { redditBackfillCollectedAt, redditBackfillTopics } from "../../../data/reddit-backfill";
import { discussionDayMs, discussionRetentionDays, isInDiscussionWindow } from "../../../lib/discussion-window";
import { localPreviewFeed } from "../../../lib/local-preview-feed";
import { publicFeedCache } from "../../../lib/public-feed-cache";
import { verifiedRedditReview } from "../../../lib/reddit-review-auth";
import { decideReviews, excludedThreads, mergeReview, readDecisions, reviewQueue, type ReviewDecision } from "../../../lib/reddit-review";
import { mergeRedditSearches, readRedditTopic, readTavilySearchBudget, searchRedditTopics, type RedditTopic } from "../../../lib/reddit-collection";
import { searchSerpApiReddit } from "../../../lib/reddit-serpapi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

const trialDays = 7;
const collectionIntervalMs = discussionDayMs / 2;
const trialRuns = (trialDays * discussionDayMs) / collectionIntervalMs;
const maxRunHistory = discussionRetentionDays * 2;
// Previously stored snapshots may contain 100 days of twice-daily run metadata.
// Read those safely, then trim on the next normal conditional write.
const readableRunLimit = Math.max(maxRunHistory, 200);
const snapshotPath = "nervos-lens/reddit-trial-v1.json";
const responseHeaders = { "Cache-Control": "no-store" };
const storeTimeoutMs = 4000;
const maxSnapshotBytes = 4 * 1024 * 1024;

type Provider = "tavily" | "serpapi";
type ProviderReport = {
  status: "success" | "failed" | "quota-paused" | "not-configured";
  firstAttemptAt: string | null;
  lastCollectedAt: string | null;
  completedSearches: number;
  found: number;
};
type Run = {
  startedAt: string;
  finishedAt?: string;
  status: "running" | "success" | "failed" | "quota-paused";
  completedSearches?: number;
  returned?: number;
  dated?: number;
  found?: number;
  added?: number;
  candidateUrls?: string[];
  providers?: Record<Provider, ProviderReport>;
};
type Snapshot = { decisions?: ReviewDecision[]; lastWebImportAt?: string; runs: Run[]; items: RedditTopic[]; pilotStartedAt?: string; lastCollectedAt?: string };
type Stored = { snapshot: Snapshot; etag: string };

const emptySnapshot: Snapshot = { runs: [], items: [] };
const initialSnapshot: Snapshot = { runs: [], items: redditBackfillTopics };

function dayStart(time: number) {
  return Math.floor(time / discussionDayMs) * discussionDayMs;
}

function collectionSlot(time: number) {
  return Math.floor(time / collectionIntervalMs) * collectionIntervalMs;
}

function pruneTopics(items: RedditTopic[], now: number) {
  return items.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now));
}

function isTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isRun(value: unknown): value is Run {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<Run>;
  return isTimestamp(run.startedAt)
    && (run.status === "running" || ((run.status === "success" || run.status === "failed" || run.status === "quota-paused")
      && isTimestamp(run.finishedAt) && Date.parse(run.finishedAt) >= Date.parse(run.startedAt)));
}

function readSnapshot(value: unknown): Snapshot {
  if (!value || typeof value !== "object") throw new Error("Invalid Reddit snapshot.");
  const { runs, items, pilotStartedAt, lastCollectedAt, lastWebImportAt } = value as Partial<Snapshot>;
  if (!Array.isArray(runs) || runs.length < 1 || runs.length > readableRunLimit || !runs.every(isRun) || !Array.isArray(items)) {
    throw new Error("Invalid Reddit snapshot.");
  }
  // The public read only returns the supported post metadata, even if the stored object has other fields.
  const topics = new Map<string, RedditTopic>();
  for (const item of items) {
    const topic = readRedditTopic(item);
    if (topic && (!topics.has(topic.id) || (topics.get(topic.id)?.publishedAtEstimated && !topic.publishedAtEstimated))) {
      topics.set(topic.id, topic);
    }
  }
  // Older quota-paused runs could advance the timestamp after a partial search.
  // Keep a saved cursor when its successful run has aged out of the log.
  const savedCursor = isTimestamp(lastCollectedAt)
    && !runs.some(run => run.status === "quota-paused" && run.finishedAt === lastCollectedAt)
    ? lastCollectedAt : undefined;
  return {
    runs,
    decisions: readDecisions((value as Partial<Snapshot>).decisions, Date.now()),
    items: [...topics.values()],
    lastWebImportAt: isTimestamp(lastWebImportAt) ? lastWebImportAt : undefined,
    pilotStartedAt: isTimestamp(pilotStartedAt) ? pilotStartedAt : runs[0].startedAt,
    lastCollectedAt: runs.findLast(({ status }) => status === "success")?.finishedAt ?? savedCursor,
  };
}

async function readStored(forWrite = false): Promise<Stored | null> {
  const signal = AbortSignal.timeout(storeTimeoutMs);
  const result = await get(snapshotPath, {
    access: "private",
    useCache: false,
    headers: forWrite ? { "Accept-Encoding": "identity" } : undefined,
    abortSignal: signal,
  });
  if (!result) return null;
  if (result.statusCode !== 200 || !result.blob.etag) throw new Error("Unreadable Reddit snapshot.");
  if (result.blob.size > maxSnapshotBytes) {
    await result.stream.cancel();
    throw new Error("Reddit snapshot is too large.");
  }
  let etag = result.blob.etag;
  const snapshot = readSnapshot(await new Response(result.stream).json());
  if (forWrite && etag.startsWith("W/")) {
    const metadata = await head(snapshotPath, { abortSignal: signal });
    if (metadata.etag !== etag.slice(2)) throw new Error("Reddit snapshot changed during read.");
    etag = metadata.etag;
  }
  return { snapshot, etag };
}

async function writeStored(snapshot: Snapshot, etag?: string) {
  const body = JSON.stringify(snapshot);
  if (Buffer.byteLength(body) > maxSnapshotBytes) throw new Error("Reddit snapshot is too large.");
  const result = await put(snapshotPath, body, {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: etag !== undefined,
    ifMatch: etag,
    contentType: "application/json",
    abortSignal: AbortSignal.timeout(storeTimeoutMs),
  });
  publicReddit.invalidate();
  return result;
}

// Legacy snapshots have no diagnostic counts. Never project arbitrary run fields.
function searchCounts(run: Run | undefined) {
  if (!run || (run.status !== "success" && run.status !== "quota-paused")) return null;
  const { completedSearches, returned, dated, found, added } = run;
  if (![completedSearches, returned, dated, found, added].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)) return null;
  return { completedSearches, returned, dated, found, added };
}

function publicReport(report: ProviderReport) {
  const { status, lastCollectedAt, completedSearches, found } = report;
  if (!["success", "failed", "quota-paused", "not-configured"].includes(status)
    || !Number.isSafeInteger(completedSearches) || !Number.isSafeInteger(found)) return null;
  return { status, lastCollectedAt: isTimestamp(lastCollectedAt) ? lastCollectedAt : null, completedSearches, found };
}

// Search health is independent of how many results still need human or
// public-page verification. A normal run does not guarantee exhaustive coverage.
function coverage(runs: Run[], now: number) {
  const run = runs.at(-1);
  if (!run) return "unknown";
  if (run.status === "running") return now - Date.parse(run.startedAt) > maxDuration * 1000 ? "limited" : "unknown";
  if (run.status !== "success" || now - Date.parse(run.startedAt) > collectionIntervalMs + 3600000
    || (runs.length >= 2 && runs.slice(-2).every(r => r.status === "success" && searchCounts(r)?.returned === 0))) {
    return "limited";
  }
  const providers = [run.providers?.tavily, run.providers?.serpapi];
  if (providers.some(p => p && p.status !== "success")) return "limited";
  if (!providers.every(p => p && publicReport(p) && p.completedSearches > 0 && isTimestamp(p.lastCollectedAt))) return "unknown";
  return "normal";
}

function projectFeed(snapshot: Snapshot) {
  const now = Date.now();
  const { runs, items, pilotStartedAt } = snapshot;
  const visibleItems = pruneTopics(items, now);
  const latestRun = runs.at(-1);
  const reports = latestRun?.providers;
  const successes = runs.filter(({ status }) => status === "success");
  // Every search revisits at least seven days. Credit only the preceding
  // complete UTC day, not every date a provider might have indexed.
  const searchedDays = [...new Set(successes
    .filter(run => Number.isSafeInteger(run.completedSearches) && (run.completedSearches ?? 0) > 0)
    .map(run => dayStart(Date.parse(run.startedAt)) - discussionDayMs)
    .filter(start => start >= now - discussionRetentionDays * discussionDayMs && start < dayStart(now))
    .map(start => new Date(start).toISOString().slice(0, 10)))];
  const trialInProgress = pilotStartedAt && now < collectionSlot(Date.parse(pilotStartedAt)) + trialDays * discussionDayMs;
  const completedDays = new Set(successes.map(({ startedAt }) => dayStart(Date.parse(startedAt)))).size;
  const hasBackfill = visibleItems.some(({ publishedAtEstimated }) => publishedAtEstimated === false);
  const lastCollectedAt = snapshot.lastCollectedAt ?? (hasBackfill ? redditBackfillCollectedAt : null);
  const interrupted = latestRun?.status === "running" && now - Date.parse(latestRun.startedAt) > maxDuration * 1000;
  const searchCoverage = coverage(runs, now);
  const queue = reviewQueue(visibleItems, runs, now, snapshot.decisions);
  const pendingReviews = runs.length ? queue.undated.length + queue.estimated.length : null;
  const status = latestRun?.status === "failed" || interrupted ? "degraded"
    : latestRun?.status === "quota-paused" ? "paused" : lastCollectedAt ? "active" : "pending";
  return {
    status,
    items: visibleItems,
    searchedDays,
    lastCollectedAt,
    lastSearch: searchCounts(latestRun),
    providers: reports?.tavily && reports?.serpapi ? {
      tavily: publicReport(reports.tavily), serpapi: publicReport(reports.serpapi),
    } : null,
    lastWebImportAt: snapshot.lastWebImportAt ?? null,
    searchCoverage,
    pendingReviews,
    // Conservative combined flag for legacy snapshots and statistical comparisons.
    coverageLimited: searchCoverage !== "normal" || pendingReviews !== 0,
    collectionStarted: Boolean(pilotStartedAt),
    trial: trialInProgress ? {
      completedDays: Math.min(completedDays, trialDays),
      totalDays: trialDays,
      completedRuns: successes.length,
      totalRuns: trialRuns,
      ended: false,
    } : null,
  };
}

const publicReddit = publicFeedCache("reddit", async () => {
  const current = await readStored();
  if (!current) return null;
  // A running slot can become interrupted after 45 seconds. Never cache it,
  // the run history, its ETag or failed passes in the shared Data Cache.
  return { feed: projectFeed(current.snapshot), running: current.snapshot.runs.at(-1)?.status === "running" };
}, value => !value.running && (value.feed.status === "active" || value.feed.status === "paused"));

function snapshotResponse(feed = projectFeed(emptySnapshot), {
  unavailable = false, preview = false, configured = false,
}: { unavailable?: boolean; preview?: boolean; configured?: boolean } = {}) {
  const now = Date.now();
  return Response.json({
    ...feed,
    status: unavailable ? "degraded" : feed.status,
    items: pruneTopics(feed.items, now),
    nextCollectedAt: configured ? collectionSlot(now) + collectionIntervalMs : null,
    preview,
  }, { headers: responseHeaders });
}

function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const authorization = request.headers.get("Authorization");
  if (!secret || !authorization) return false;
  const supplied = createHash("sha256").update(authorization).digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(supplied, expected);
}

function collectionResponse(status: number, data: Record<string, unknown>) {
  return Response.json(data, { status, headers: responseHeaders });
}

function blobConfigured() {
  return Boolean(process.env.BLOB_STORE_ID?.trim() || process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

function searchKeys() {
  return { tavily: process.env.TAVILY_API_KEY?.trim(), serpapi: process.env.SERPAPI_API_KEY?.trim() };
}

async function runProvider(provider: Provider, apiKey: string | undefined, snapshot: Snapshot, now: number) {
  // Before the migration, every completed search was a Tavily search. Once
  // both can run, never borrow the other provider's success as a cursor.
  const previous = snapshot.runs.findLast(run => run.providers)?.providers?.[provider];
  const legacy = !previous && provider === "tavily" ? snapshot : undefined;
  const lastCollectedAt = previous?.lastCollectedAt ?? legacy?.lastCollectedAt ?? null;
  const firstAttemptAt = previous?.firstAttemptAt ?? legacy?.pilotStartedAt ?? (apiKey ? new Date(now).toISOString() : null);
  const report: ProviderReport = {
    status: "not-configured", firstAttemptAt, lastCollectedAt, completedSearches: 0, found: 0,
  };
  if (!apiKey) return { report, result: null };
  const since = lastCollectedAt ? Date.parse(lastCollectedAt)
    : (firstAttemptAt ? Date.parse(firstAttemptAt) : now) - trialDays * discussionDayMs;
  const days = Math.min(discussionRetentionDays, Math.max(7, Math.ceil((now - since) / discussionDayMs)));
  try {
    const result = provider === "tavily"
      ? await searchRedditTopics(apiKey, now, days, await readTavilySearchBudget(apiKey))
      : await searchSerpApiReddit(apiKey, now, days);
    report.status = result.failed ? "failed" : result.exhausted ? "quota-paused" : "success";
    if (report.status === "success") report.lastCollectedAt = new Date().toISOString();
    report.completedSearches = result.completedSearches;
    report.found = result.items.length;
    if (result.failed) console.warn("Incomplete Reddit search", provider, result.failures.join(", "));
    return { report, result };
  } catch (error) {
    // Never pass upstream messages, request URLs or account data to logs.
    const status = error instanceof Error
      ? /^(?:SerpApi|Tavily usage) returned HTTP (\d{3})\.$/.exec(error.message)?.[1] : undefined;
    report.status = "failed";
    const issue = status ? `http-${status}` : error instanceof Error && error.name === "TimeoutError" ? "timeout"
      : error instanceof Error && error.message.includes("free plan") ? "free-plan-unverified" : "allowance-check-failed";
    console.warn("Reddit provider unavailable", provider, issue);
    return { report, result: null, issue };
  }
}

// Only the signed operator receipt includes the matched IDs and per-provider
// raw counts. Never return candidates, snippets or underlying request data.
function operatorReport({ report, result, issue }: Awaited<ReturnType<typeof runProvider>>) {
  return {
    ...publicReport(report),
    returned: result?.returned ?? 0, dated: result?.dated ?? 0,
    undated: result?.candidateUrls.length ?? 0,
    failures: issue ? [issue] : result?.failures ?? [],
    ids: result?.items.map(item => item.id) ?? [],
  };
}

async function collect(mode: "scheduled" | "retry-failed", signedSlot?: number) {
  const keys = searchKeys();
  if (process.env.VERCEL_ENV !== "production" || !blobConfigured()) {
    return collectionResponse(503, { error: "Reddit collection is not configured in production." });
  }

  const now = Date.now();
  const slot = collectionSlot(now);
  const retry = mode === "retry-failed";
  if (retry && (signedSlot !== slot || !keys.tavily || !keys.serpapi)) {
    return collectionResponse(409, { error: "Retry requires the current slot and both providers." });
  }
  try {
    const current = await readStored(true);
    const snapshot = current?.snapshot ?? initialSnapshot;
    const { runs, items } = snapshot;
    const retained = pruneTopics(items, now);
    if (!keys.tavily && !keys.serpapi) {
      if (current && (retained.length !== items.length || runs.length > maxRunHistory)) {
        await writeStored({ ...snapshot, items: retained, runs: runs.slice(-maxRunHistory) }, current.etag);
      }
      return collectionResponse(200, { status: "awaiting-configuration" });
    }
    const attempts = runs.filter(({ startedAt }) => collectionSlot(Date.parse(startedAt)) === slot);
    if (retry) {
      // Keep both attempts in the log. A retried failure cannot be retried
      // again, and concurrent operators must still win the same ETag claim.
      const previous = attempts[0];
      const interrupted = previous?.status === "running" && now - Date.parse(previous.startedAt) > maxDuration * 1000;
      if (attempts.length !== 1 || previous !== runs.at(-1) || (previous.status !== "failed" && !interrupted)) {
        return collectionResponse(409, { error: "No eligible failed collection in this slot." });
      }
    } else if (attempts.length) {
      return collectionResponse(200, { status: "already-attempted" });
    }
    const latestRun = runs.at(-1);
    if (latestRun?.status === "running" && now - Date.parse(latestRun.startedAt) < maxDuration * 1000) {
      return collectionResponse(200, { status: "already-running" });
    }

    const run: Run = { startedAt: new Date(now).toISOString(), status: "running" };
    const recentRuns = runs.slice(1 - maxRunHistory);
    const claimedSnapshot = {
      ...snapshot,
      items: retained,
      pilotStartedAt: snapshot.pilotStartedAt ?? run.startedAt,
      runs: [...recentRuns, run],
    };
    // One conditional claim covers both providers, even on duplicate cron delivery.
    const claim = await writeStored(claimedSnapshot, current?.etag);
    const [tavily, serpapi] = await Promise.all([
      runProvider("tavily", keys.tavily, snapshot, now),
      runProvider("serpapi", keys.serpapi, snapshot, now),
    ]);
    const providers = { tavily: tavily.report, serpapi: serpapi.report };
    const statuses = Object.values(providers).map(report => report.status);
    const results = [tavily.result, serpapi.result].filter(result => result !== null);
    const merged = mergeRedditSearches(retained, results, reviewQueue(retained, runs, now, snapshot.decisions).undated,
      excludedThreads(snapshot.decisions ?? []));
    const complete: Run = {
      ...run, providers,
      status: statuses.includes("success") ? "success" : statuses.includes("failed") ? "failed" : "quota-paused",
      finishedAt: new Date().toISOString(),
      completedSearches: results.reduce((sum, r) => sum + r.completedSearches, 0),
      returned: results.reduce((sum, r) => sum + r.returned, 0),
      dated: results.reduce((sum, r) => sum + r.dated, 0),
      found: merged.found,
      added: merged.added,
      candidateUrls: merged.candidateUrls,
    };
    await writeStored({
      ...claimedSnapshot,
      items: merged.items,
      lastCollectedAt: complete.status === "success" ? complete.finishedAt : snapshot.lastCollectedAt,
      runs: [...recentRuns, complete],
    }, claim.etag);
    // Counts only. Keep the private queue, search data and thread IDs out of logs.
    console.info("Reddit collection counts", JSON.stringify({
      mode, tavilyReturned: tavily.result?.returned ?? 0, serpapiReturned: serpapi.result?.returned ?? 0,
      ...merged.counts, added: merged.added,
    }));
    return collectionResponse(complete.status === "failed" ? 502 : 200, {
      status: complete.status, ...searchCounts(complete),
      ...(retry && {
        providers: { tavily: operatorReport(tavily), serpapi: operatorReport(serpapi) },
        overlap: tavily.result?.items.filter(a => serpapi.result?.items.some(b => a.id === b.id)).length ?? 0,
      }),
    });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      return collectionResponse(409, { error: "Another Reddit collection changed the snapshot." });
    }
    console.warn("Reddit snapshot could not be updated", error instanceof Error ? error.constructor.name : "UnknownError");
    return collectionResponse(503, { error: "Reddit snapshot is temporarily unavailable." });
  }
}

// Daily web review does not run searches. A separate signed operator action
// can recover one failed slot without opening the cron endpoint.
export async function POST(request: Request) {
  if (process.env.VERCEL_ENV !== "production" || !blobConfigured()) return collectionResponse(403, {});
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length < 1 || length > 96 * 1024) return collectionResponse(413, {});
  const body = await request.text();
  if (Buffer.byteLength(body) !== length || !verifiedRedditReview(request.headers.get("x-reddit-review"), body)) {
    return collectionResponse(401, {});
  }
  const payload = await new Response(body).json().catch(() => null);
  const action = payload?.action;
  if (action === "retry-failed") {
    if (Object.keys(payload).length !== 2 || !Number.isSafeInteger(payload.slot)) return collectionResponse(400, {});
    return collect("retry-failed", payload.slot);
  }
  const decision = action === "decisions-plan" || action === "decisions-apply";
  const apply = action === "apply" || action === "decisions-apply";
  if (!decision && action !== "queue" && action !== "plan" && action !== "apply") return collectionResponse(400, {});
  try {
    const current = await readStored(apply);
    if (!current) return collectionResponse(503, { error: "Existing Reddit snapshot required." });
    const { snapshot, etag } = current;
    const now = Date.now();
    if (action === "queue") {
      return collectionResponse(200, reviewQueue(snapshot.items, snapshot.runs, now, snapshot.decisions));
    }
    const merged = decision
      ? decideReviews(snapshot.items, snapshot.runs, snapshot.decisions ?? [], payload.rows, now)
      : mergeReview(snapshot.items, payload.rows, now);
    if (!merged || merged.items.length > 5000) return collectionResponse(400, { error: "Invalid or conflicting Reddit records." });
    const { receipt, items } = merged;
    if (apply && ("changed" in receipt ? receipt.changed : receipt.added || receipt.updated)) {
      const latest = snapshot.runs.at(-1);
      if (latest?.status === "running" && now - Date.parse(latest.startedAt) < maxDuration * 1000) {
        return collectionResponse(409, { error: "Collection in progress. Retry after it finishes." });
      }
      if ("decisions" in merged) {
        await writeStored({ ...snapshot, items, decisions: merged.decisions }, etag);
      } else {
        const verified = new Set(items.filter(item => !item.publishedAtEstimated).map(item => item.url.toLowerCase()));
        const decisions = snapshot.decisions?.filter(row => !verified.has(row.url.toLowerCase()));
        await writeStored({ ...snapshot, items, decisions, lastWebImportAt: new Date(now).toISOString() }, etag);
      }
    }
    return collectionResponse(200, { action, ...receipt });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) return collectionResponse(409, { error: "Snapshot changed. Retry." });
    return collectionResponse(503, { error: "Reddit import unavailable." });
  }
}

export async function GET(request: Request) {
  const preview = localPreviewFeed(request, "reddit");
  if (preview) return preview;
  if (request.headers.has("x-vercel-cron-schedule") || new URL(request.url).searchParams.get("refresh") === "1") {
    if (!cronAuthorized(request)) return collectionResponse(401, { error: "Unauthorized Reddit collection." });
    return collect("scheduled");
  }
  if (process.env.VERCEL_ENV !== "production") {
    if (!process.env.VERCEL_ENV && process.env.REDDIT_PILOT_PREVIEW === "1") {
      return snapshotResponse(projectFeed(initialSnapshot), { preview: true });
    }
    return snapshotResponse();
  }
  if (!blobConfigured()) return snapshotResponse(projectFeed(initialSnapshot));
  const keys = searchKeys();
  const configured = Boolean(keys.tavily || keys.serpapi);
  try {
    const current = await publicReddit.read();
    return snapshotResponse(current?.feed ?? projectFeed(initialSnapshot), { configured });
  } catch {
    return snapshotResponse(projectFeed(initialSnapshot), { unavailable: true });
  }
}
