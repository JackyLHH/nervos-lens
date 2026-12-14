import { unstable_cache } from "next/cache";
import type { Topic } from "../../../lib/briefing";
import { isInDiscussionWindow } from "../../../lib/discussion-window";

const forumOrigin = "https://talk.nervos.org";
const refreshSeconds = 1800;
const clockToleranceMs = 60_000;
const requestTimeoutMs = 8_000;
const maximumResponseBytes = 1024 * 1024;
const maximumTopics = 100;

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function timestamp(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const date = Date.parse(value);
  return Number.isFinite(date) ? new Date(date).toISOString() : null;
}

function count(value: unknown): number | null {
  return typeof value === "number" && value >= 0 && Number.isSafeInteger(value) ? value : null;
}

function publicTopics(payload: unknown): Topic[] {
  const list = asObject(asObject(payload)?.topic_list)?.topics;
  if (!Array.isArray(list) || list.length > maximumTopics) {
    throw new Error("Invalid Nervos Talk topic list");
  }

  const topics = new Map<string, Topic>();
  for (const entry of list) {
    const topic = asObject(entry);
    if (!topic) throw new Error("Invalid Nervos Talk topic");
    if (topic.visible === false || topic.unlisted === true || topic.read_restricted === true
      || (topic.archetype !== undefined && topic.archetype !== "regular")) continue;

    const topicId = count(topic.id);
    const title = typeof topic.title === "string" ? topic.title.trim().slice(0, 350) : "";
    const publishedAt = timestamp(topic.created_at);
    if (!topicId || !title || !publishedAt) throw new Error("Missing Nervos Talk topic metadata");

    const id = `nervos-talk:${topicId}`;
    const lastPostAt = timestamp(topic.last_posted_at);
    const updatedAt = lastPostAt && lastPostAt > publishedAt ? lastPostAt : publishedAt;
    const previous = topics.get(id);
    if (previous && previous.updatedAt > updatedAt) continue;

    const postsCount = count(topic.posts_count);
    topics.set(id, {
      id,
      source: "nervos-talk",
      title,
      url: `${forumOrigin}/t/${topicId}`,
      publishedAt,
      updatedAt,
      replyCount: postsCount ? postsCount - 1 : count(topic.reply_count),
    });
  }

  return Array.from(topics.values()).sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}

async function readForumJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Missing Nervos Talk response body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(json + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maximumResponseBytes) throw new Error("Oversized Nervos Talk response");
      json += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function observedAt(response: Response, topics: Topic[], now: number): string | null {
  const date = Date.parse(response.headers.get("Date") ?? "");
  const mostRecentActivity = Date.parse(topics[0]?.updatedAt ?? "");
  if (!Number.isFinite(date) || date > now || date + clockToleranceMs < mostRecentActivity) return null;
  return new Date(date).toISOString();
}

function snapshot(items: Topic[], asOf: string | null, status: "active" | "degraded", description: string, httpStatus = 200) {
  return Response.json({
    asOf,
    sources: [{ id: "nervos-talk", label: "Nervos Talk", status, lastSuccessAt: asOf, description }],
    items,
  }, { status: httpStatus, headers: { "Cache-Control": "no-store" } });
}

const publicForumSnapshot = unstable_cache(async () => {
  const response = await fetch(`${forumOrigin}/latest.json`, {
    headers: { Accept: "application/json", "User-Agent": "NervosLens/1.0" },
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok || Number(response.headers.get("Content-Length")) > maximumResponseBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Nervos Talk request unavailable");
  }

  const topics = publicTopics(await readForumJson(response));
  const now = Date.now();
  return {
    items: topics.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now)),
    asOf: observedAt(response, topics, now),
  };
}, ["nervos-talk-public-topics"], { revalidate: refreshSeconds });

export async function GET() {
  try {
    const forum = await publicForumSnapshot();
    const now = Date.now();
    const { asOf } = forum;
    const items = forum.items.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now));
    if (asOf && now - Date.parse(asOf) > refreshSeconds * 1000 + clockToleranceMs) {
      return snapshot(items, asOf, "degraded", "Showing a cached public topic list past its update interval.");
    }
    return snapshot(items, asOf, "active", "Latest public topic titles, publication and activity times, and reply counts.");
  } catch {
    return snapshot([], null, "degraded", "The public topic list is temporarily unavailable.", 503);
  }
}
