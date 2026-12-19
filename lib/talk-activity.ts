import type { TalkReply, Topic } from "./briefing";

type Listing = { topics: Topic[]; ownerIds: ReadonlyMap<string, number>; more: boolean };

type ActivitySource = {
  now: number;
  cutoff: number;
  topics: (page: number) => Promise<Listing>;
  posts: (before: number | null) => Promise<unknown>;
  summarize: (post: Record<string, unknown>) => string | null;
};

function positiveId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

// Join on the public list, never on a title supplied by a reply. This includes older
// threads while keeping removed, unlisted and restricted parents out of the feed.
// Leave headroom for busy periods. The date cutoff normally ends paging first.
// The API supplies a shared deadline. Neither budget proves completeness.
async function listParents(source: ActivitySource) {
  const parents = new Map<string, Topic>();
  const owners = new Map<string, number>();
  try {
    for (let page = 0; page < 40; page++) {
      const { topics, ownerIds, more } = await source.topics(page);
      if (!topics.length) break;
      const previousSize = parents.size;
      for (const topic of topics) {
        const previous = parents.get(topic.id);
        if (previous && previous.updatedAt >= topic.updatedAt) continue;
        parents.set(topic.id, topic);
        const owner = ownerIds.get(topic.id);
        if (owner) owners.set(topic.id, owner);
      }
      if (more && parents.size === previousSize) break;
      // Pinned topics and bumps need not follow post chronology. Check the whole
      // page and verify the join against actual in-window posts below.
      if (!more || topics.every(topic => Date.parse(topic.updatedAt) < source.cutoff)) {
        return { parents, owners, complete: true };
      }
    }
  } catch { /* Use only the public parents received before the failure. */ }
  return { parents, owners, complete: false };
}

type PendingReply = { reply: TalkReply; userId: number | null };

async function listPosts(source: ActivitySource) {
  const byTopic = new Map<string, PendingReply[]>();
  const seen = new Set<number>();
  let before: number | null = null;
  let valid = true;
  try {
    for (let page = 0; page < 140; page++) {
      const rows = object(await source.posts(before))?.latest_posts;
      if (!Array.isArray(rows) || !rows.length || rows.length > 100) break;
      for (const value of rows) {
        const row = object(value);
        if (!row || row.post_type !== 1 || row.hidden || row.deleted_at || row.user_deleted || row.deleted ||
          row.visible === false || row.unlisted || row.read_restricted || (row.archetype && row.archetype !== "regular")) continue;
        const { id, topic_id: parent, post_number: postNumber, user_id: userId } = row;
        const created = typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN;
        if (!positiveId(id) || !positiveId(parent) || !positiveId(postNumber) || !Number.isFinite(created)) {
          valid = false;
          continue;
        }
        if (created < source.cutoff || created > source.now || seen.has(id)) continue;
        seen.add(id);
        const key = "nervos-talk:" + parent;
        // An opening post is a topic, never a reply. Keep the ID for the coverage check.
        if (!byTopic.has(key)) byTopic.set(key, []);
        if (postNumber === 1) continue;
        byTopic.get(key)!.push({
          userId: positiveId(userId) ? userId : null,
          reply: {
            id, postNumber, author: typeof row.username === "string" ? row.username.trim() : "",
            publishedAt: new Date(created).toISOString(), isTopicAuthor: false,
            url: "https://talk.nervos.org/t/" + parent + "/" + postNumber,
            summary: source.summarize(row),
          },
        });
      }
      const last = object(rows.at(-1));
      if (!last || !positiveId(last.id) || (before !== null && last.id >= before)) break;
      if (typeof last.created_at === "string" && Date.parse(last.created_at) < source.cutoff) {
        return { byTopic, complete: valid };
      }
      before = last.id;
    }
  } catch { /* Keep the successfully read pages and flag partial coverage. */ }
  return { byTopic, complete: false };
}

export async function collectTalkActivity(source: ActivitySource) {
  const [listing, stream] = await Promise.all([listParents(source), listPosts(source)]);
  const { parents, owners } = listing;
  const items: Topic[] = [];
  let complete = listing.complete && stream.complete;
  for (const key of stream.byTopic.keys()) if (!parents.has(key)) complete = false;
  for (const topic of parents.values()) {
    const owner = owners.get(topic.id);
    const talkReplies = (stream.byTopic.get(topic.id) ?? []).map(({ reply, userId }) => {
      reply.isTopicAuthor = owner && userId ? owner === userId
        : Boolean(topic.author && reply.author && topic.author.toLowerCase() === reply.author.toLowerCase());
      return reply;
    }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.id - a.id);
    if (!talkReplies.length && Date.parse(topic.publishedAt) < source.cutoff) continue;
    items.push({ ...topic, talkReplies });
  }
  return { items, complete };
}

// Trim again at read time so cached data ages out between scheduled runs.
// A bump, edit or moderator action by itself never brings back an old topic.
export function currentTalkActivity(items: Topic[], cutoff: number, now: number) {
  const current: Topic[] = [];
  for (const topic of items) {
    const created = Date.parse(topic.publishedAt);
    if (!Number.isFinite(created) || created > now) continue;
    const talkReplies = topic.talkReplies?.filter(reply => {
      const time = Date.parse(reply.publishedAt);
      return time >= cutoff && time <= now;
    });
    if (created >= cutoff || talkReplies?.length) current.push({ ...topic, talkReplies });
  }
  return current;
}
