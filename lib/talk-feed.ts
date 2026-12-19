import type { Topic } from "./briefing";

export type TalkMode = "active" | "new";

export function matchesTalkTopic(topic: Topic, search: string) {
  return `${topic.title} @${topic.author ?? ""}`.toLowerCase().includes(search)
    || topic.talkReplies?.some(reply => ("@" + reply.author).toLowerCase().includes(search));
}

// Count the in-window replies retained by selectTalkTopics, never the
// lifetime engagement metric displayed alongside a thread.
export function countTalkReplies(topics: readonly Topic[]) {
  return topics.reduce((sum, topic) => sum + (topic.talkReplies?.length ?? 0), 0);
}

export function selectTalkTopics(items: readonly Topic[], now: number, days: number, mode: TalkMode, search = "") {
  const start = now - days * 86_400_000;
  const result: Topic[] = [];
  for (const topic of items) {
    const published = Date.parse(topic.publishedAt);
    if (topic.source !== "nervos-talk" || !Number.isFinite(published) || published > now) continue;
    const talkReplies = topic.talkReplies?.filter(reply => {
      const t = Date.parse(reply.publishedAt);
      return t >= start && t <= now;
    }) ?? [];
    if (published < start && (mode === "new" || !talkReplies.length)) continue;
    const selected = { ...topic, talkReplies };
    if (!search || matchesTalkTopic(selected, search)) result.push(selected);
  }
  return result;
}

export function countTalkActivity(items: readonly Topic[], now: number) {
  const topics = { last24Hours: 0, last7Days: 0, last30Days: 0 };
  const replies = { ...topics };
  for (const [key, days] of [["last24Hours", 1], ["last7Days", 7], ["last30Days", 30]] as const) {
    const active = selectTalkTopics(items, now, days, "active");
    topics[key] = active.length;
    replies[key] = countTalkReplies(active);
  }
  return { topics, replies };
}
