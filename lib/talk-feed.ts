import type { Topic } from "./briefing";

export type TalkMode = "active" | "new";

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
    if (search && !`${topic.title} @${topic.author ?? ""}`.toLowerCase().includes(search)
      && !talkReplies.some(reply => ("@" + reply.author).toLowerCase().includes(search))) continue;
    result.push({ ...topic, talkReplies });
  }
  return result;
}

export function countTalkActivity(items: readonly Topic[], now: number) {
  const topics = { last24Hours: 0, last7Days: 0, last30Days: 0 };
  const replies = { ...topics };
  for (const [key, days] of [["last24Hours", 1], ["last7Days", 7], ["last30Days", 30]] as const) {
    const active = selectTalkTopics(items, now, days, "active");
    topics[key] = active.length;
    replies[key] = active.reduce((sum, topic) => sum + (topic.talkReplies?.length ?? 0), 0);
  }
  return { topics, replies };
}
