import { createHash, timingSafeEqual } from "node:crypto";
import { BlobPreconditionFailedError, get, head, put } from "@vercel/blob";
import type { Topic } from "../../../../lib/briefing";
import { discussionDayMs, discussionRetentionDays, isInDiscussionWindow } from "../../../../lib/discussion-window";
import { localPreviewFeed } from "../../../../lib/local-preview-feed";
import { publicFeedCache } from "../../../../lib/public-feed-cache";

const snapshotPath = "x-approved/snapshot.json";
const requestTimeoutMs = 8_000;
const maximumSnapshotBytes = 4 * 1024 * 1024;
// The publisher combines many 2,000-post intake batches into one bounded snapshot.
const maximumPosts = 6_000;
const clockToleranceMs = 60_000;
const responseHeaders = { "Cache-Control": "no-store" };

type SourceStatus = "active" | "pending" | "degraded";
type Counts = { last24Hours: number; last7Days: number; last30Days: number };
type Collection = { lastCollectedAt: string | null; countsAtCapture: Counts };
type Snapshot = {
  asOf: string | null;
  items: Topic[];
  hasMore: boolean;
  sources: ReturnType<typeof xSource>[];
  collection?: Collection;
};
type CapturedSnapshot = Snapshot & { capturedAt: string };
type StoredSnapshot = { etag: string; snapshot: CapturedSnapshot };

const emptySnapshot: Snapshot = { asOf: null, items: [], hasMore: false, sources: [] };
const activeDescription = `Published X posts from the last ${discussionRetentionDays} days.`;

class SnapshotTooLarge extends Error {}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function timestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return null;

  const day = new Date(`${match[1]}T00:00:00Z`);
  const date = new Date(value);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== match[1]
    || !Number.isFinite(date.valueOf())) return null;
  return date.toISOString();
}

function count(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || value < 0 || !Number.isSafeInteger(value)) {
    throw new Error("Invalid X public count");
  }
  return value;
}

function publicPost(value: unknown, asOf: string): Topic {
  const post = asObject(value);
  const match = typeof post?.url === "string"
    ? /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})\/status\/([1-9]\d{0,19})$/.exec(post.url)
    : null;
  if (!post || post.source !== "x" || !match) throw new Error("Invalid approved X post link");

  const [, handle, statusId] = match;
  const id = `x:${statusId}`;
  if (post.id !== id
    || (post.author !== undefined && (typeof post.author !== "string" || post.author.toLowerCase() !== handle.toLowerCase()))) {
    throw new Error("Invalid approved X post identity");
  }

  const title = typeof post.title === "string" ? post.title.trim() : "";
  const publishedAt = timestamp(post.publishedAt);
  const updatedAt = timestamp(post.updatedAt);
  if (!title || title.length > 500 || !publishedAt || !updatedAt || updatedAt < publishedAt || updatedAt > asOf) {
    throw new Error("Invalid approved X post metadata");
  }

  return {
    id,
    source: "x",
    title,
    author: handle.toLowerCase(),
    url: `https://x.com/${handle.toLowerCase()}/status/${statusId}`,
    publishedAt,
    updatedAt,
    replyCount: count(post.replyCount),
    viewCount: count(post.viewCount),
    likeCount: count(post.likeCount),
    repostCount: count(post.repostCount),
  };
}

function xSource(status: SourceStatus, asOf: string | null, description: string) {
  return { id: "x", label: "X", status, lastSuccessAt: asOf, description };
}

function readCollection(value: unknown, capturedAt: string): Collection | undefined {
  if (value === undefined) return undefined;

  const data = asObject(value);
  const counts = asObject(data?.countsAtCapture);
  if (!data || !counts) throw new Error("Invalid X collection metadata");

  const lastCollectedAt = timestamp(data.lastCollectedAt);
  if (data.lastCollectedAt !== null && (!lastCollectedAt || lastCollectedAt > capturedAt)) {
    throw new Error("Invalid X collection time");
  }

  const last24Hours = count(counts.last24Hours);
  const last7Days = count(counts.last7Days);
  const last30Days = count(counts.last30Days);
  if (last24Hours === null || last7Days === null || last30Days === null
    || last24Hours > last7Days || last7Days > last30Days) {
    throw new Error("Invalid X collection counts");
  }
  return { lastCollectedAt, countsAtCapture: { last24Hours, last7Days, last30Days } };
}

function readSnapshot(payload: unknown): CapturedSnapshot {
  const data = asObject(payload);
  const capturedAt = timestamp(data?.capturedAt);
  if (!data || !capturedAt || Date.parse(capturedAt) > Date.now() + clockToleranceMs
    || !Array.isArray(data.items) || data.items.length > maximumPosts
    || !Array.isArray(data.sources) || data.sources.length > 1 || typeof data.hasMore !== "boolean") {
    throw new Error("Invalid approved X snapshot");
  }

  const collection = readCollection(data.collection, capturedAt);
  if (data.items.length === 0 && data.sources.length === 0 && data.asOf === null && !data.hasMore) {
    return { capturedAt, ...emptySnapshot, collection };
  }

  const asOf = timestamp(data.asOf);
  const source = asObject(data.sources[0]);
  if (!asOf || asOf > capturedAt || data.items.length === 0
    || source?.id !== "x" || source.label !== "X" || source.status !== "active" || timestamp(source.lastSuccessAt) !== asOf) {
    throw new Error("Invalid approved X source metadata");
  }

  const items = data.items.map((item) => publicPost(item, asOf));
  if (new Set(items.map(({ id }) => id)).size !== items.length) throw new Error("Duplicate approved X posts");
  return { capturedAt, asOf, items, hasMore: data.hasMore, sources: [xSource("active", asOf, activeDescription)], collection };
}

async function readJson(body: ReadableStream<Uint8Array> | null): Promise<unknown> {
  if (!body) throw new Error("Missing approved X snapshot");
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > maximumSnapshotBytes) throw new SnapshotTooLarge();
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function storedSnapshot(signal: AbortSignal, forWrite = false): Promise<StoredSnapshot | null> {
  const result = await get(snapshotPath, {
    access: "private",
    useCache: false,
    abortSignal: signal,
    headers: forWrite ? { "Accept-Encoding": "identity" } : undefined,
  });
  if (!result) return null;
  if (result.statusCode !== 200 || !result.blob.etag) throw new Error("Unreadable approved X snapshot");
  if (result.blob.size > maximumSnapshotBytes) {
    await result.stream.cancel().catch(() => undefined);
    throw new SnapshotTooLarge();
  }
  return { etag: result.blob.etag, snapshot: readSnapshot(await readJson(result.stream)) };
}

function removeExpired(snapshot: CapturedSnapshot, now: number): CapturedSnapshot {
  const cutoff = now - discussionRetentionDays * discussionDayMs;
  const items = snapshot.items.filter(({ publishedAt }) => Date.parse(publishedAt) >= cutoff);
  if (items.length === snapshot.items.length) return snapshot;
  if (items.length === 0) return { capturedAt: snapshot.capturedAt, ...emptySnapshot, collection: snapshot.collection };
  // The collector exports the newest posts first, so any omitted posts are also past the cutoff.
  return { ...snapshot, items, hasMore: false };
}

function rollingCounts(items: readonly Topic[], now: number): Counts {
  const counts = { last24Hours: 0, last7Days: 0, last30Days: 0 };
  for (const { publishedAt } of items) {
    const age = now - Date.parse(publishedAt);
    if (age < 0 || age > 30 * discussionDayMs) continue;
    counts.last30Days += 1;
    if (age <= 7 * discussionDayMs) counts.last7Days += 1;
    if (age <= discussionDayMs) counts.last24Hours += 1;
  }
  return counts;
}

const publicX = publicFeedCache("x", async () => {
  const stored = await storedSnapshot(AbortSignal.timeout(requestTimeoutMs));
  if (!stored) return null;
  const snapshot = removeExpired(stored.snapshot, Date.now());
  const items = snapshot.items.map(item => (
    /\p{Script=Han}/u.test(item.title) ? { ...item, title: "English summary unavailable" } : item
  ));
  return { ...snapshot, items };
});

function snapshotResponse(status: SourceStatus, description: string, data: CapturedSnapshot | null = null, now = Date.now()) {
  const { asOf, items, hasMore, collection } = data ? removeExpired(data, now) : emptySnapshot;
  const visibleItems = items.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now));
  // The analysis history can be truncated while all three Discussions windows
  // are still complete. Only fall back to captured counts if the card needs them.
  const cardTruncated = hasMore && !visibleItems.some(item => Date.parse(item.publishedAt) < now - 30 * discussionDayMs);
  const capturedCounts = cardTruncated ? collection?.countsAtCapture : undefined;
  return Response.json({
    asOf,
    items: visibleItems,
    hasMore,
    status,
    sources: [xSource(status, asOf, description)],
    lastCollectedAt: collection?.lastCollectedAt ?? null,
    counts: capturedCounts ?? rollingCounts(visibleItems, now),
    countsAsOf: capturedCounts && data ? data.capturedAt : null,
    countsArePartial: status !== "active" || (!collection && cardTruncated),
  }, { status: status === "degraded" ? 503 : 200, headers: responseHeaders });
}

function blobConfigured() {
  return Boolean(process.env.BLOB_STORE_ID?.trim() || process.env.BLOB_READ_WRITE_TOKEN?.trim());
}

export async function GET(request: Request) {
  const preview = localPreviewFeed(request, "x");
  if (preview) return preview;
  if (request.headers.has("x-vercel-cron-schedule")) return pruneExpired(request);
  if (!blobConfigured()) {
    return snapshotResponse("pending", "The X feed has not been connected.");
  }

  try {
    const snapshot = await publicX.read();
    if (!snapshot) return snapshotResponse("pending", "The first X snapshot is still pending.");
    return snapshotResponse("active", activeDescription, snapshot);
  } catch {
    return snapshotResponse("degraded", "The X feed is temporarily unavailable.");
  }
}

function secretMatches(sent: string | null, expected: string): boolean {
  if (sent === null) return false;
  return timingSafeEqual(createHash("sha256").update(sent).digest(), createHash("sha256").update(expected).digest());
}

function writeError(status: number, error: string) {
  return Response.json({ error }, { status, headers: responseHeaders });
}

function receipt(snapshot: CapturedSnapshot, superseded = false) {
  const { capturedAt, asOf, items, hasMore } = snapshot;
  return Response.json({ capturedAt, asOf, receivedCount: items.length, hasMore, superseded }, { headers: responseHeaders });
}

async function writeSnapshot(serialized: string, current: StoredSnapshot | null, signal: AbortSignal) {
  let etag = current?.etag;
  if (etag?.startsWith("W/")) {
    // A weak CDN tag can only become a strong tag after verifying the storage version.
    const metadata = await head(snapshotPath, { abortSignal: signal });
    if (metadata.etag !== etag.slice(2)) return false;
    etag = metadata.etag;
  }

  try {
    await put(snapshotPath, serialized, {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: current !== null,
      ifMatch: etag,
      abortSignal: signal,
    });
    publicX.invalidate();
    return true;
  } catch (error) {
    // A competing first write can appear as a duplicate pathname instead of an ETag mismatch.
    if (error instanceof BlobPreconditionFailedError || current === null) return false;
    throw error;
  }
}

async function pruneExpired(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || !secretMatches(request.headers.get("Authorization"), `Bearer ${cronSecret}`)) {
    return writeError(401, "Unauthorized snapshot cleanup.");
  }
  if (!blobConfigured()) return writeError(503, "Snapshot cleanup is unavailable.");

  const signal = AbortSignal.timeout(requestTimeoutMs);
  const now = Date.now();
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await storedSnapshot(signal, true);
      if (!current) return Response.json({ removed: 0 }, { headers: responseHeaders });
      const retained = removeExpired(current.snapshot, now);
      const removed = current.snapshot.items.length - retained.items.length;
      if (!removed || await writeSnapshot(JSON.stringify(retained), current, signal)) {
        return Response.json({ removed }, { headers: responseHeaders });
      }
    }
  } catch (error) {
    console.warn("X snapshot cleanup failed", error instanceof Error ? error.constructor.name : "UnknownError");
  }
  return writeError(503, "Snapshot cleanup is temporarily unavailable.");
}

export async function PUT(request: Request) {
  const exportSecret = process.env.NERVOS_X_EXPORT_SECRET?.trim();
  if (!exportSecret) return writeError(503, "Snapshot import is unavailable.");
  if (!secretMatches(request.headers.get("X-Nervos-Export-Key"), exportSecret)) {
    return writeError(401, "Unauthorized snapshot import.");
  }
  if (!blobConfigured()) return writeError(503, "Snapshot import is unavailable.");
  if (Number(request.headers.get("Content-Length")) > maximumSnapshotBytes) {
    return writeError(413, "X snapshot is too large.");
  }

  let snapshot: CapturedSnapshot;
  let serialized: string;
  const now = Date.now();
  try {
    snapshot = removeExpired(readSnapshot(await readJson(request.body)), now);
    serialized = JSON.stringify(snapshot);
    if (Buffer.byteLength(serialized) > maximumSnapshotBytes) throw new SnapshotTooLarge();
  } catch (error) {
    return error instanceof SnapshotTooLarge
      ? writeError(413, "X snapshot is too large.")
      : writeError(400, "Invalid X snapshot.");
  }

  const signal = AbortSignal.timeout(requestTimeoutMs);
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await storedSnapshot(signal, true);
      if (current && snapshot.capturedAt < current.snapshot.capturedAt) return receipt(removeExpired(current.snapshot, now), true);
      if (current && snapshot.capturedAt === current.snapshot.capturedAt) {
        if (serialized === JSON.stringify(removeExpired(current.snapshot, now))) return receipt(snapshot);
        return writeError(409, "A different X snapshot already has this capture time.");
      }

      if (await writeSnapshot(serialized, current, signal)) return receipt(snapshot);
    }
  } catch (error) {
    console.warn("X snapshot Blob write failed", error instanceof Error ? error.constructor.name : "UnknownError");
  }
  return writeError(503, "Snapshot import is temporarily unavailable.");
}
