import { createHash, timingSafeEqual } from "node:crypto";
import { BlobPreconditionFailedError, get, head, put } from "@vercel/blob";
import { redditBackfillCollectedAt, redditBackfillTopics } from "../../../data/reddit-backfill";
import { discussionDayMs, discussionRetentionDays } from "../../../lib/discussion-window";
import { readRedditTopic, searchRedditTopics, type RedditTopic } from "../../../lib/reddit-collection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

const trialDays = 7;
const collectionIntervalMs = discussionDayMs / 2;
const trialRuns = (trialDays * discussionDayMs) / collectionIntervalMs;
const snapshotPath = "nervos-lens/reddit-trial-v1.json";
const responseHeaders = { "Cache-Control": "no-store" };
const storeTimeoutMs = 4000;
const maxSnapshotBytes = 1024 * 1024;

type Run = {
  startedAt: string;
  finishedAt?: string;
  status: "running" | "success" | "failed";
  found?: number;
  added?: number;
};
type Snapshot = { runs: Run[]; items: RedditTopic[] };
type Stored = { snapshot: Snapshot; etag: string };

const emptySnapshot: Snapshot = { runs: [], items: [] };
const initialSnapshot: Snapshot = { runs: [], items: redditBackfillTopics };

function dayStart(time: number) {
  return Math.floor(time / discussionDayMs) * discussionDayMs;
}

function collectionSlot(time: number) {
  return Math.floor(time / collectionIntervalMs) * collectionIntervalMs;
}

function trialEnd(runs: Run[]) {
  return runs.length > 0 ? collectionSlot(Date.parse(runs[0].startedAt)) + trialDays * discussionDayMs : Infinity;
}

function pruneTopics(items: RedditTopic[], now: number) {
  const cutoff = dayStart(now) - (discussionRetentionDays - 1) * discussionDayMs;
  return items.filter(({ publishedAt }) => {
    const published = Date.parse(publishedAt);
    return published >= cutoff && published <= now;
  });
}

function isRun(value: unknown): value is Run {
  if (!value || typeof value !== "object") return false;
  const run = value as Partial<Run>;
  return typeof run.startedAt === "string" && Number.isFinite(Date.parse(run.startedAt))
    && (run.status === "running" || ((run.status === "success" || run.status === "failed")
      && typeof run.finishedAt === "string" && Date.parse(run.finishedAt) >= Date.parse(run.startedAt)));
}

function readSnapshot(value: unknown): Snapshot {
  if (!value || typeof value !== "object") throw new Error("Invalid Reddit snapshot.");
  const { runs, items } = value as Partial<Snapshot>;
  if (!Array.isArray(runs) || runs.length < 1 || runs.length > trialRuns || !runs.every(isRun) || !Array.isArray(items)) {
    throw new Error("Invalid Reddit snapshot.");
  }
  // The public read only returns the supported post metadata, even if the stored object has other fields.
  const topics = new Map<string, RedditTopic>();
  for (const item of items) {
    const topic = readRedditTopic(item);
    if (topic && !topics.has(topic.id)) topics.set(topic.id, topic);
  }
  return { runs, items: [...topics.values()] };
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
  return put(snapshotPath, JSON.stringify(snapshot), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: etag !== undefined,
    ifMatch: etag,
    contentType: "application/json",
    abortSignal: AbortSignal.timeout(storeTimeoutMs),
  });
}

function snapshotResponse(snapshot: Snapshot = emptySnapshot, {
  unavailable = false, preview = false, configured = false,
}: { unavailable?: boolean; preview?: boolean; configured?: boolean } = {}) {
  const now = Date.now();
  const { runs, items } = snapshot;
  const visibleItems = pruneTopics(items, now);
  const latestRun = runs.at(-1);
  const successes = runs.filter(({ status }) => status === "success");
  const end = trialEnd(runs);
  const next = collectionSlot(now) + collectionIntervalMs;
  const latestRunSlot = latestRun ? collectionSlot(Date.parse(latestRun.startedAt)) : null;
  const ended = now >= end || (latestRunSlot === end - collectionIntervalMs && latestRun?.status !== "running");
  const completedDays = new Set(successes.map(({ startedAt }) => dayStart(Date.parse(startedAt)))).size;
  const hasBackfill = visibleItems.some(({ publishedAtEstimated }) => publishedAtEstimated === false);
  const lastCollectedAt = successes.at(-1)?.finishedAt ?? (hasBackfill ? redditBackfillCollectedAt : null);
  const interrupted = latestRun?.status === "running" && now - Date.parse(latestRun.startedAt) > maxDuration * 1000;
  const status = unavailable || latestRun?.status === "failed" || interrupted ? "degraded"
    : lastCollectedAt ? "active" : "pending";
  return Response.json({
    status,
    items: visibleItems,
    lastCollectedAt,
    nextCollectedAt: configured && next < end ? next : null,
    trial: latestRun ? {
      completedDays: Math.min(completedDays, trialDays),
      totalDays: trialDays,
      completedRuns: successes.length,
      totalRuns: trialRuns,
      ended,
    } : null,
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

async function collect(request: Request) {
  if (!cronAuthorized(request)) return collectionResponse(401, { error: "Unauthorized Reddit collection." });
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (process.env.VERCEL_ENV !== "production" || !blobConfigured()) {
    return collectionResponse(503, { error: "Reddit collection is not configured in production." });
  }

  const now = Date.now();
  const slot = collectionSlot(now);
  try {
    const current = await readStored(true);
    const { runs, items } = current?.snapshot ?? initialSnapshot;
    const retained = pruneTopics(items, now);
    if (now >= trialEnd(runs)) {
      if (retained.length !== items.length) await writeStored({ runs, items: retained }, current?.etag);
      return collectionResponse(200, { status: "trial-ended" });
    }
    if (!apiKey) {
      if (current && retained.length !== items.length) await writeStored({ runs, items: retained }, current.etag);
      return collectionResponse(200, { status: "awaiting-configuration" });
    }
    if (runs.some(({ startedAt }) => collectionSlot(Date.parse(startedAt)) === slot)) {
      return collectionResponse(200, { status: "already-attempted" });
    }

    const run: Run = { startedAt: new Date(now).toISOString(), status: "running" };
    // Claim the half-day slot before querying Tavily so repeated deliveries spend credits once.
    const claim = await writeStored({ runs: [...runs, run], items: retained }, current?.etag);
    let found: RedditTopic[];
    try {
      found = await searchRedditTopics(apiKey, now, runs.some(({ status }) => status === "success") ? 3 : 7);
    } catch (error) {
      const httpStatus = error instanceof Error
        ? /^Tavily Reddit search returned HTTP (\d{3})\.$/.exec(error.message)?.[1]
        : undefined;
      console.warn("Tavily Reddit search failed", httpStatus ? `HTTP ${httpStatus}` : "Invalid response or request failure");
      const failed: Run = { ...run, status: "failed", finishedAt: new Date().toISOString() };
      await writeStored({ runs: [...runs, failed], items: retained }, claim.etag);
      return collectionResponse(502, { error: "Tavily Reddit search failed." });
    }
    const merged = new Map(retained.map((item) => [item.id, item]));
    for (const item of found) {
      if (!merged.has(item.id)) merged.set(item.id, item);
    }
    const complete: Run = {
      ...run,
      status: "success",
      finishedAt: new Date().toISOString(),
      found: found.length,
      added: merged.size - retained.length,
    };
    const newest = [...merged.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
    await writeStored({ runs: [...runs, complete], items: newest }, claim.etag);
    return collectionResponse(200, { status: complete.status, found: complete.found, added: complete.added });
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      return collectionResponse(409, { error: "Another Reddit collection changed the snapshot." });
    }
    console.warn("Reddit snapshot could not be updated", error instanceof Error ? error.constructor.name : "UnknownError");
    return collectionResponse(503, { error: "Reddit snapshot is temporarily unavailable." });
  }
}

export async function GET(request: Request) {
  if (request.headers.has("x-vercel-cron-schedule") || new URL(request.url).searchParams.get("refresh") === "1") {
    return collect(request);
  }
  if (process.env.VERCEL_ENV !== "production") {
    if (!process.env.VERCEL_ENV && process.env.REDDIT_PILOT_PREVIEW === "1") {
      return snapshotResponse(initialSnapshot, { preview: true });
    }
    return snapshotResponse();
  }
  if (!blobConfigured()) return snapshotResponse(initialSnapshot);
  const configured = Boolean(process.env.TAVILY_API_KEY?.trim());
  try {
    const current = await readStored();
    return snapshotResponse(current?.snapshot ?? initialSnapshot, { configured });
  } catch {
    return snapshotResponse(initialSnapshot, { unavailable: true });
  }
}
