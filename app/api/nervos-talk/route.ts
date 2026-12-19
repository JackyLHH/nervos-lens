import { createHash, timingSafeEqual } from "node:crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import { after } from "next/server";
import type { Topic } from "../../../lib/briefing";
import { discussionDayMs, discussionRetentionDays, isInDiscussionWindow } from "../../../lib/discussion-window";
import { localPreviewFeed } from "../../../lib/local-preview-feed";
import { collectTalkActivity, currentTalkActivity } from "../../../lib/talk-activity";
import { talkReplySummary } from "../../../lib/talk-reply-summary";
import { readTalkTranslation } from "../../../lib/talk-translation";

export const maxDuration = 60;

const forumOrigin = "https://talk.nervos.org";
const refreshSeconds = 1800;
const combinedRefreshSeconds = 3600;
const clockToleranceMs = 60_000;
const requestTimeoutMs = 8_000;
const maximumResponseBytes = 1024 * 1024;
const maximumTopics = 100;
// Preserve the page budget per retained day. Cold requests are still bounded
// by the same timeouts and incomplete scans must not claim full coverage.
const maximumCombinedPages = Math.ceil(discussionRetentionDays / 3);
const combinedTimeoutMs = 12_000;
const combinedCacheTag = "nervos-talk-combined-topics";
const activityCacheTag = "nervos-talk-activity";
const activityTimeoutMs = 40_000;

type ForumCollection = { lastCollectedAt: string; complete: boolean };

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

function topicList(payload: unknown) {
  const data = asObject(payload);
  const listing = asObject(data?.topic_list);
  if (!listing || !Array.isArray(listing.topics) || listing.topics.length > maximumTopics) {
    throw new Error("Invalid Nervos Talk topic list");
  }
  const usernames = new Map<number, string>();
  if (Array.isArray(data?.users)) {
    for (const entry of data.users) {
      const user = asObject(entry);
      const username = typeof user?.username === "string" ? user.username.trim() : "";
      if (typeof user?.id === "number" && Number.isSafeInteger(user.id) && username) {
        usernames.set(user.id, username);
      }
    }
  }
  return { entries: listing.topics, more: listing.more_topics_url, usernames };
}

function originalAuthorId(topic: Record<string, unknown>): number | undefined {
  if (!Array.isArray(topic.posters)) return undefined;
  const original = topic.posters.map(asObject).find((poster) =>
    typeof poster?.description === "string" && /^Original Poster(?:,|$)/.test(poster.description),
  );
  return typeof original?.user_id === "number" ? original.user_id : undefined;
}

function publicTopics(list: readonly unknown[], usernames: ReadonlyMap<number, string>, ownerIds?: Map<string, number>): Topic[] {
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
    const ownerId = originalAuthorId(topic);
    if (ownerId !== undefined) ownerIds?.set(id, ownerId);
    const author = ownerId === undefined ? undefined : usernames.get(ownerId);
    topics.set(id, {
      id,
      source: "nervos-talk",
      title,
      ...(author && { author }),
      url: `${forumOrigin}/t/${topicId}`,
      publishedAt,
      updatedAt,
      replyCount: postsCount ? postsCount - 1 : count(topic.reply_count),
      viewCount: count(topic.views),
      likeCount: count(topic.like_count),
    });
  }

  return Array.from(topics.values()).sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}

function chronologicalEnd(entries: readonly unknown[], previous: number): number | null {
  let oldest = previous;
  for (const entry of entries) {
    const topic = asObject(entry);
    if (topic?.pinned === true || topic?.pinned_globally === true) continue;
    const createdAt = typeof topic?.created_at === "string" ? Date.parse(topic.created_at) : NaN;
    if (!Number.isFinite(createdAt) || createdAt > oldest) return null;
    oldest = createdAt;
  }
  return oldest;
}

async function readForumJson(response: Response, limit: number): Promise<unknown> {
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
      if (bytes > limit) throw new Error("Oversized Nervos Talk response");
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

function snapshot(
  items: Topic[],
  asOf: string | null,
  status: "active" | "degraded",
  description: string,
  { collection, httpStatus = 200 }: { collection?: ForumCollection; httpStatus?: number } = {},
) {
  return Response.json({
    asOf,
    sources: [{ id: "nervos-talk", label: "Nervos Talk", status, lastSuccessAt: asOf, description }],
    items,
    ...(collection ? { collection } : {}),
  }, { status: httpStatus, headers: { "Cache-Control": "no-store" } });
}

async function fetchForumJson(url: string, signal: AbortSignal, limit = maximumResponseBytes) {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "Accept-Language": "en", "User-Agent": "NervosLens/1.0" },
    cache: "no-store",
    redirect: "manual",
    signal,
  });
  if (!response.ok || Number(response.headers.get("Content-Length")) > limit) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("Nervos Talk request unavailable");
  }

  return { response, payload: await readForumJson(response, limit) };
}

async function fetchTopicList(url: string, signal: AbortSignal) {
  const { response, payload } = await fetchForumJson(url, signal);
  return { response, ...topicList(payload) };
}

const publicForumSnapshot = unstable_cache(async () => {
  const { response, entries, usernames } = await fetchTopicList(`${forumOrigin}/latest.json`, AbortSignal.timeout(requestTimeoutMs));
  const topics = publicTopics(entries, usernames);
  const now = Date.now();
  return {
    items: topics.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now)),
    asOf: observedAt(response, topics, now),
  };
}, ["nervos-talk-public-topics-v3", String(discussionRetentionDays)], { revalidate: refreshSeconds });

const combinedForumSnapshot = unstable_cache(async () => {
  const now = Date.now();
  const cutoff = now - discussionRetentionDays * discussionDayMs;
  const signal = AbortSignal.timeout(combinedTimeoutMs);
  const retained = new Map<string, Topic>();
  const endpoint = new URL("/latest.json?order=created", forumOrigin);
  let oldestUnpinned: number | null = Infinity;
  let asOf: string | null = null;
  let complete = false;

  for (let page = 0; page < maximumCombinedPages; page += 1) {
    if (page > 0) endpoint.searchParams.set("page", String(page));
    try {
      const { response, entries, more, usernames } = await fetchTopicList(endpoint.href, signal);
      const topics = publicTopics(entries, usernames);
      if (more != null && typeof more !== "string") throw new Error("Invalid Nervos Talk pagination");

      for (const topic of topics) {
        if (!isInDiscussionWindow(topic.publishedAt, now)) continue;
        const existing = retained.get(topic.id);
        if (!existing || existing.updatedAt <= topic.updatedAt) retained.set(topic.id, topic);
      }

      const observed = observedAt(response, topics, Date.now());
      if (page === 0) asOf = observed;
      else if (!asOf || !observed) asOf = null;
      else if (observed < asOf) asOf = observed;

      if (oldestUnpinned !== null) oldestUnpinned = chronologicalEnd(entries, oldestUnpinned);
      if (!more || (oldestUnpinned !== null && oldestUnpinned < cutoff)) {
        complete = true;
        break;
      }
    } catch (error) {
      if (page === 0) throw error;
      break;
    }
  }

  const items = [...retained.values()].sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
  return { items, asOf, collection: { lastCollectedAt: new Date(Date.now()).toISOString(), complete } };
}, [combinedCacheTag, "v3", String(discussionRetentionDays)], { tags: [combinedCacheTag], revalidate: combinedRefreshSeconds });

// Keep this cache independent of the topic-only snapshot used for the daily briefing.
// Only the bounded public projection is cached, never a Discourse response body.
const cachedActivity = unstable_cache(async () => {
  const now = Date.now();
  const cutoff = now - discussionRetentionDays * discussionDayMs;
  const signal = AbortSignal.timeout(activityTimeoutMs);
  let asOf: string | null = null;
  const { items, complete } = await collectTalkActivity({
    now, cutoff, summarize: talkReplySummary,
    async topics(page) {
      const { entries, more, usernames } = await fetchTopicList(
        `${forumOrigin}/latest.json?order=activity&page=${page}&no_definitions=true`, signal);
      if (more != null && typeof more !== "string") throw new Error("Invalid Nervos Talk pagination");
      const ownerIds = new Map<string, number>();
      return { topics: publicTopics(entries, usernames, ownerIds), ownerIds, more: Boolean(more) };
    },
    async posts(before) {
      const url = `${forumOrigin}/posts.json` + (before ? "?before=" + before : "");
      const { response, payload } = await fetchForumJson(url, signal, 4 * maximumResponseBytes);
      if (!before) asOf = observedAt(response, [], Date.now());
      return payload;
    },
  });
  if (!complete && !items.length) throw new Error("Nervos Talk activity unavailable");
  return { items, asOf, collection: { lastCollectedAt: new Date().toISOString(), complete } };
}, [activityCacheTag, "v2", String(discussionRetentionDays)], { tags: [activityCacheTag], revalidate: combinedRefreshSeconds });

// Share one cold fetch across simultaneous visitors on the same instance.
let pendingActivity: ReturnType<typeof cachedActivity> | undefined;
async function activitySnapshot() {
  pendingActivity ??= cachedActivity().finally(() => { pendingActivity = undefined; });
  const data = await pendingActivity;
  const now = Date.now();
  return { ...data, items: currentTalkActivity(data.items, now - discussionRetentionDays * discussionDayMs, now) };
}

function canRefresh(authorization: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!authorization || !secret) return false;
  const supplied = createHash("sha256").update(authorization).digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(supplied, expected);
}

function participantResult(participantCount: number | null, status = 200) {
  return Response.json({ participantCount }, { status, headers: { "Cache-Control": "no-store" } });
}

async function translateReply(parameter: string) {
  const result = (summary: string | null, status = 200) =>
    Response.json({ summary }, { status, headers: { "Cache-Control": "no-store" } });
  const id = /^[1-9]\d{0,15}$/.test(parameter) ? count(Number(parameter)) : null;
  if (!id) return result(null, 400);
  try {
    const { items, collection } = await activitySnapshot();
    for (const topic of items) {
      const reply = topic.talkReplies?.find(row => row.id === id);
      if (reply) return result(reply.summary ?? await readTalkTranslation(id, collection.lastCollectedAt));
    }
    return result(null, collection.complete ? 404 : 503);
  } catch {
    return result(null, 503);
  }
}

async function participantsFor(topicParameter: string) {
  const topicId = /^[1-9]\d{0,15}$/.test(topicParameter) ? count(Number(topicParameter)) : null;
  if (topicId === null) return participantResult(null, 400);

  try {
    const id = `nervos-talk:${topicId}`;
    const combined = await combinedForumSnapshot().catch(() => null);
    const combinedTopic = combined?.items.find((item) => item.id === id);
    const recentTopic = combinedTopic && isInDiscussionWindow(combinedTopic.publishedAt, Date.now()) ? combinedTopic : null;
    const active = recentTopic ? null : await activitySnapshot().catch(() => null);
    const activeTopic = active?.items.find((item) => item.id === id);
    const latest = recentTopic || activeTopic ? null : await publicForumSnapshot().catch(() => null);
    const topic = recentTopic ?? activeTopic ?? latest?.items.find((item) =>
      item.id === id && isInDiscussionWindow(item.publishedAt, Date.now()));
    if (!topic) return participantResult(null, combined?.collection.complete ? 404 : 503);

    const cachedCount = unstable_cache(async () => {
      // An anonymous JSON read does not request visit tracking. Persist only the numeric aggregate.
      const { payload } = await fetchForumJson(`${forumOrigin}/t/${topicId}.json`, AbortSignal.timeout(requestTimeoutMs));
      const detail = asObject(payload);
      if (!detail || detail.id !== topicId || detail.visible === false || detail.unlisted === true
        || detail.read_restricted === true || (detail.archetype !== undefined && detail.archetype !== "regular")) {
        return null;
      }
      return count(detail.participant_count);
    }, ["nervos-talk-participants-v1", String(topicId), topic.updatedAt, String(topic.replyCount)], {
      revalidate: refreshSeconds,
    });
    return participantResult(await cachedCount());
  } catch {
    return participantResult(null, 503);
  }
}

export async function GET(request?: Request) {
  const params = request ? new URL(request.url).searchParams : null;
  const activity = params?.get("scope") === "activity";
  const participantTopic = params?.get("participantTopic") ?? null;
  const translationPost = params?.get("translationPost") ?? null;
  if ((!activity && participantTopic === null && translationPost === null) || params?.get("refresh") === "1") {
    const preview = localPreviewFeed(request, "nervos-talk");
    if (preview) return preview;
  }
  const combined = params?.get("scope") === "combined";
  const refresh = combined && params?.get("refresh") === "1";
  if (refresh && !canRefresh(request?.headers.get("Authorization") ?? null)) {
    return Response.json({ error: "Unauthorized Nervos Talk refresh." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (!combined && participantTopic !== null) return participantsFor(participantTopic);
  if (!combined && translationPost !== null) return translateReply(translationPost);

  try {
    if (refresh) {
      revalidateTag(combinedCacheTag, { expire: 0 });
      revalidateTag(activityCacheTag, { expire: 0 });
      after(async () => {
        const activity = await activitySnapshot().catch(() => null);
        if (!activity?.collection.complete) console.warn("Nervos Talk activity refresh incomplete.");
      });
    }
    if (activity) {
      const { items, asOf, collection } = await activitySnapshot();
      const stale = !asOf || Date.now() - Date.parse(asOf) > combinedRefreshSeconds * 1000 + clockToleranceMs;
      return snapshot(items, asOf, !collection.complete || stale ? "degraded" : "active",
        !collection.complete ? `Some public topics or replies are missing from the last ${discussionRetentionDays} days.`
          : stale ? "Showing a cached activity snapshot past its update interval."
            : `Public topics and replies from the last ${discussionRetentionDays} days, including replies to older threads.`, { collection });
    }
    const forum = combined ? await combinedForumSnapshot() : { ...await publicForumSnapshot(), collection: undefined };
    const now = Date.now();
    const { asOf, collection } = forum;
    const items = forum.items.filter(({ publishedAt }) => isInDiscussionWindow(publishedAt, now));
    if (collection?.complete === false) {
      return snapshot(items, asOf, "degraded", `Showing an incomplete public topic list. The ${discussionRetentionDays}-day collection did not finish.`, {
        collection, httpStatus: refresh ? 503 : 200,
      });
    }
    const cacheSeconds = combined ? combinedRefreshSeconds : refreshSeconds;
    if (asOf && now - Date.parse(asOf) > cacheSeconds * 1000 + clockToleranceMs) {
      return snapshot(items, asOf, "degraded", "Showing a cached public topic list past its update interval.", {
        collection, httpStatus: refresh ? 503 : 200,
      });
    }
    const description = combined ? `Public topics created in the last ${discussionRetentionDays} days, with replies, views, and likes.`
      : "Latest public topic titles, publication and activity times, replies, views, and likes.";
    return snapshot(items, asOf, "active", description, { collection });
  } catch {
    return snapshot([], null, "degraded", "The public topic list is temporarily unavailable.", { httpStatus: 503 });
  }
}
