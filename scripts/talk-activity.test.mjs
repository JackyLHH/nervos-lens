import assert from "node:assert/strict";
import test from "node:test";
import { collectTalkActivity, currentTalkActivity } from "../lib/talk-activity.ts";

const now = Date.parse("2026-12-18T10:00:00.000Z");
const day = 86_400_000;
const cutoff = now - 30 * day;
const stamp = age => new Date(now - age).toISOString();

function topic(id, age, activeAge = age) {
  return {
    id: "nervos-talk:" + id, source: "nervos-talk", title: "Topic " + id, author: "Builder",
    publishedAt: stamp(age), updatedAt: stamp(activeAge), url: "https://talk.nervos.org/t/" + id,
    viewCount: 125, replyCount: 20, likeCount: 9,
  };
}

function post(id, parent, number, age, extras = {}) {
  return { id, topic_id: parent, post_number: number, post_type: 1, user_id: 77, username: "Member",
    created_at: stamp(age), raw: "A private intermediate body", ...extras };
}

const old = topic(41, 100 * day, 1000);
const recent = topic(45, day, 1234);
const newTopic = topic(46, 2 * day);
const beforeCutoff = post(3, 41, 2, 31 * day);
const page = (...latest_posts) => ({ latest_posts });

function source(overrides) {
  return {
    now, cutoff, summarize: () => "Brief public text",
    topics: async () => ({ topics: [old, recent, newTopic], ownerIds: new Map([[old.id, 5]]), more: false }),
    ...overrides,
  };
}

test("old topics return once for recent visible replies with distinct post identities and no raw fields", async () => {
  const read = [], listed = [];
  const data = await collectTalkActivity(source({
    topics: async n => {
      listed.push(n);
      return { topics: n === 0 ? [recent, newTopic] : [old, newTopic, topic(52, 50 * day, 1000)],
        ownerIds: new Map([[old.id, 5]]), more: n === 0 };
    },
    posts: async before => {
      read.push(before);
      return before === null ? page(
        post(87, 41, 17, 1000, { username: "Renamed", user_id: 5 }),
        post(86, 45, 4, 1234, { username: "builder" }),
        post(85, 45, 1, day),
      ) : page(
        post(86, 45, 4, 1234),
        post(84, 41, 16, 2 * day, { username: "Builder", user_id: 22 }),
        post(83, 41, 15, 30 * day),
        beforeCutoff,
      );
    },
  }));
  assert.deepEqual(read, [null, 85]);
  assert.deepEqual(listed, [0, 1]);
  assert.equal(data.complete, true);
  assert.equal(data.items.length, 3);
  const thread = data.items.find(item => item.id === old.id);
  assert.equal(thread.viewCount, 125);
  assert.equal(thread.replyCount, 20);
  assert.equal(thread.likeCount, 9);
  assert.equal(thread.publishedAt, old.publishedAt);
  assert.deepEqual(thread.talkReplies.map(r => r.postNumber), [17, 16, 15]);
  assert.deepEqual(thread.talkReplies[0], {
    author: "Renamed", id: 87, postNumber: 17, summary: "Brief public text", publishedAt: stamp(1000),
    url: "https://talk.nervos.org/t/41/17", isTopicAuthor: true,
  });
  assert.equal(thread.talkReplies[1].isTopicAuthor, false);
  assert.equal(data.items.find(t => t.id === recent.id).talkReplies.length, 1);
  assert.equal(data.items.find(t => t.id === recent.id).talkReplies[0].isTopicAuthor, true);
  assert.equal(data.items.find(t => t.id === newTopic.id).talkReplies.length, 0);
  assert.doesNotMatch(JSON.stringify(data), /private intermediate|user_id|ownerIds/);
  const aged = currentTalkActivity(data.items, cutoff + 1, now + 1);
  assert.equal(aged.find(item => item.id === old.id).talkReplies.length, 2);
  assert.equal(currentTalkActivity(data.items, now - 999, now + 30 * day - 999).length, 0);
});

test("a bump or edit cannot revive an old topic and no hidden, private or system posts appear", async () => {
  const flags = [{ post_type: 2 }, { hidden: true }, { deleted_at: stamp(1) }, { deleted: true },
    { user_deleted: true }, { read_restricted: true }, { unlisted: true }, { visible: false }, { archetype: "private_message" }];
  const data = await collectTalkActivity(source({
    posts: async () => page(...flags.map((extra, i) => post(88 - i, 41, 22 - i, 1000, extra)),
      post(70, 41, 6, 31 * day, { updated_at: stamp(10) }), beforeCutoff),
  }));
  assert.equal(data.complete, true);
  assert.deepEqual(data.items.map(item => item.id), [recent.id, newTopic.id]);
});

test("stalled cursors, malformed or interrupted pages and unlisted parents flag limited coverage", async () => {
  for (const next of [async () => page(), async () => { throw new Error("throttled"); },
    async () => page(post(87, 41, 17, 1000)), async () => page({ post_type: 1 }, beforeCutoff)]) {
    const data = await collectTalkActivity(source({
      posts: async before => before ? next() : page(post(87, 41, 17, 1000)),
    }));
    assert.equal(data.complete, false);
    assert.equal(data.items.find(item => item.id === old.id).talkReplies.length, 1);
  }
  const data = await collectTalkActivity(source({ posts: async () => page(post(71, 90, 7, 1234), beforeCutoff) }));
  assert.equal(data.complete, false);
  assert.ok(!data.items.some(t => t.id === "nervos-talk:90"));
  const missingTopics = await collectTalkActivity(source({
    topics: async () => { throw new Error("unavailable"); }, posts: async () => page(post(71, 41, 7, 1234), beforeCutoff),
  }));
  assert.deepEqual(missingTopics, { items: [], complete: false });
});

test("100-day scans join deep pages, preserve public old parents only with active replies, and age out at read time", async () => {
  const start = now - 100 * day;
  const parent = topic(42, 160 * day, 100 * day);
  let pages = 0;
  const data = await collectTalkActivity(source({
    cutoff: start,
    topics: async n => ({
      topics: n === 13 ? [parent, topic(77, 85 * day)] : [topic(1000 + n, (60 + n) * day)],
      ownerIds: new Map([[parent.id, 77]]), more: n < 13,
    }),
    posts: async () => ++pages <= 45 ? page(post(200 - pages, 1000, 101 - pages, pages * day))
      : page(post(77, 42, 5, 100 * day), post(76, 42, 4, 100 * day + 1)),
  }));
  assert.equal(data.complete, true);
  assert.equal(pages, 46);
  assert.equal(data.items.find(t => t.id === parent.id).talkReplies[0].isTopicAuthor, true);
  assert.deepEqual(data.items.find(t => t.id === parent.id).talkReplies.map(r => r.id), [77]);
  const aged = currentTalkActivity(data.items, start + 1, now + 1);
  assert.ok(!aged.some(t => t.id === parent.id));
  assert.ok(aged.some(t => t.id === "nervos-talk:77"));
});

test("repeated topic pages stop early and do not certify complete coverage", async () => {
  let requests = 0;
  const data = await collectTalkActivity(source({
    topics: async () => { requests++; return { topics: [recent], ownerIds: new Map(), more: true }; },
    posts: async () => page(beforeCutoff),
  }));
  assert.equal(data.complete, false);
  assert.equal(requests, 2);
});
