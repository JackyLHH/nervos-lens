import type { Topic } from "../lib/briefing";

const forumOrigin = "https://talk.nervos.org";
const snapshotKey = "nervos-talk/snapshot.json";
const refreshInterval = 30 * 60 * 1000;
const failureBackoff = 5 * 60 * 1000;
const refreshLeaseTime = 20_000;
const requestTimeout = 8_000;
const maximumSnapshotBytes = 1024 * 1024;
const maximumTopics = 100;
const historyLimit = 500;
const historyAge = 30 * 24 * 60 * 60 * 1000;

type Snapshot = {
  asOf: string | null;
  status: "active" | "degraded";
  refreshAfter: number;
  items: Topic[];
  archive?: Topic[];
};

const emptySnapshot: Snapshot = { asOf: null, status: "degraded", refreshAfter: 0, items: [] };

class ForumError extends Error {
  constructor(readonly retryAfter: number) {
    super("Nervos Talk temporarily unavailable");
  }
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function timestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function count(value: unknown): number | null {
  return typeof value === "number" && value >= 0 && Number.isSafeInteger(value) ? value : null;
}

function currentTopics(payload: unknown): Topic[] {
  const list = asObject(asObject(payload)?.topic_list)?.topics;
  if (!Array.isArray(list) || list.length > maximumTopics) {
    throw new Error("Nervos Talk returned an invalid topic list");
  }

  const topics = new Map<string, Topic>();
  for (const entry of list) {
    const topic = asObject(entry);
    if (!topic) throw new Error("Nervos Talk returned an invalid topic");
    if (topic.visible === false || topic.unlisted === true || topic.read_restricted === true
      || (topic.archetype !== undefined && topic.archetype !== "regular")) continue;

    const topicId = count(topic.id);
    const title = typeof topic.title === "string" ? topic.title.trim().slice(0, 350) : "";
    const publishedAt = timestamp(topic.created_at);
    if (!topicId || !title || !publishedAt) throw new Error("Nervos Talk returned incomplete topic metadata");

    const id = `nervos-talk:${topicId}`;
    const lastPostAt = timestamp(topic.last_posted_at);
    const updatedAt = lastPostAt && lastPostAt > publishedAt ? lastPostAt : publishedAt;
    const postsCount = count(topic.posts_count);
    const replyCount = postsCount ? postsCount - 1 : count(topic.reply_count);
    const previous = topics.get(id);
    if (previous && previous.updatedAt > updatedAt) continue;

    topics.set(id, {
      id,
      source: "nervos-talk",
      title,
      url: `${forumOrigin}/t/${topicId}`,
      publishedAt,
      updatedAt,
      replyCount,
    });
  }

  return Array.from(topics.values()).sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}

function retryTime(header: string | null, now: number): number {
  if (!header) return 0;
  const time = /^\d+$/.test(header) ? now + Number(header) * 1000 : Date.parse(header);
  return Number.isFinite(new Date(time).valueOf()) ? time : 0;
}

async function readForumJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Nervos Talk returned no response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(json + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maximumSnapshotBytes) throw new Error("Nervos Talk response is oversized");
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function fetchTopics(fetchImpl: typeof fetch): Promise<Topic[]> {
  const response = await fetchImpl(`${forumOrigin}/latest.json`, {
    headers: { Accept: "application/json", "User-Agent": "NervosSentimentMonitor/1.0" },
    redirect: "manual",
    signal: AbortSignal.timeout(requestTimeout),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new ForumError(retryTime(response.headers.get("Retry-After"), Date.now()));
  }
  if (Number(response.headers.get("Content-Length")) > maximumSnapshotBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Nervos Talk response is oversized");
  }
  return currentTopics(await readForumJson(response));
}

async function readSnapshot(bucket: R2Bucket): Promise<{ etag: string | null; snapshot: Snapshot }> {
  const object = await bucket.get(snapshotKey);
  if (!object) return { etag: null, snapshot: emptySnapshot };
  if (object.size > maximumSnapshotBytes) {
    await object.body.cancel().catch(() => undefined);
    return { etag: object.etag, snapshot: emptySnapshot };
  }

  try {
    const data = await object.json<Snapshot>();
    if ((data?.status === "active" || data?.status === "degraded")
      && (data.asOf === null || timestamp(data.asOf) === data.asOf)
      && Number.isFinite(data.refreshAfter) && Array.isArray(data.items) && data.items.length <= maximumTopics) {
      return { etag: object.etag, snapshot: data };
    }
  } catch {
    // Invalid persisted data can be replaced using its ETag.
  }
  return { etag: object.etag, snapshot: emptySnapshot };
}

function saveSnapshot(bucket: R2Bucket, snapshot: Snapshot, etag: string | null) {
  return bucket.put(snapshotKey, JSON.stringify(snapshot), {
    onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: "application/json" },
  });
}

function archiveTopics(previous: Snapshot, current: Topic[], now: number) {
  const cutoff = now - historyAge;
  const archive = new Map<string, Topic>();
  for (const topic of [...(previous.archive ?? previous.items), ...current]) {
    const publishedAt = Date.parse(topic.publishedAt);
    if (publishedAt >= cutoff && publishedAt <= now) archive.set(topic.id, topic);
  }
  return [...archive.values()]
    .sort((first, second) => second.publishedAt.localeCompare(first.publishedAt))
    .slice(0, historyLimit);
}

async function latestSnapshot(bucket: R2Bucket, fetchImpl: typeof fetch): Promise<Snapshot> {
  const { etag, snapshot: previous } = await readSnapshot(bucket);
  const now = Date.now();
  if (previous.refreshAfter > now) return previous;

  // The lease saves prior data while one request refreshes it. After an interrupted refresh, another request can acquire the expired lease.
  const lease = await saveSnapshot(bucket, { ...previous, refreshAfter: now + refreshLeaseTime }, etag);
  if (!lease) return (await readSnapshot(bucket)).snapshot;

  let snapshot: Snapshot;
  try {
    const items = await fetchTopics(fetchImpl);
    const refreshedAt = Date.now();
    snapshot = {
      asOf: new Date(refreshedAt).toISOString(),
      status: "active",
      refreshAfter: refreshedAt + refreshInterval,
      items,
      archive: archiveTopics(previous, items, refreshedAt),
    };
  } catch (error) {
    const retryAfter = error instanceof ForumError ? error.retryAfter : 0;
    snapshot = { ...previous, status: "degraded", refreshAfter: Math.max(Date.now() + failureBackoff, retryAfter) };
  }

  try {
    const saved = await saveSnapshot(bucket, snapshot, lease.etag);
    return saved ? snapshot : (await readSnapshot(bucket)).snapshot;
  } catch {
    return snapshot;
  }
}

function snapshotResponse(snapshot: Snapshot, status = 200) {
  let description = "论坛最新公开主题的标题、发布时间、最近活动和回复数。";
  if (snapshot.status === "degraded") {
    description = snapshot.asOf ? "论坛暂时无法同步，当前显示上次成功采集的主题。" : "暂未取得论坛公开主题。";
  }

  return Response.json({
    asOf: snapshot.asOf,
    sources: [{ id: "nervos-talk", label: "Nervos Talk", status: snapshot.status, lastSuccessAt: snapshot.asOf, description }],
    items: snapshot.items,
    archive: snapshot.archive ?? snapshot.items,
  }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function nervosTalkSnapshot(request: Request, env: Cloudflare.Env, fetchImpl: typeof fetch = fetch) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (!env.BUCKET) return snapshotResponse(emptySnapshot, 503);

  try {
    return snapshotResponse(await latestSnapshot(env.BUCKET, fetchImpl));
  } catch {
    return snapshotResponse(emptySnapshot, 503);
  }
}
