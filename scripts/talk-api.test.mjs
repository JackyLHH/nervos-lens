import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Use the real endpoint and translators without a Next server or external
// requests. Cache reads deliberately return the original, now-aging snapshot.
const cache = `
  export function unstable_cache(read) {
    const values = new Map();
    return (...args) => {
      const key = JSON.stringify(args);
      if (!values.has(key)) values.set(key, read(...args));
      return values.get(key);
    };
  }
  export function revalidateTag() {}
`;
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "next/cache" || name === "next/server") {
      const code = name === "next/cache" ? cache : "export function after() {}";
      return { url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true };
    }
    if (name.startsWith(".") && !name.endsWith(".ts")) return next(name + ".ts", context);
    return next(name, context);
  },
});
const { GET } = await import("../app/api/nervos-talk/route.ts");
hooks.deregister();

const now = Date.parse("2026-12-18T13:42:00Z");
const day = 86_400_000;
const cutoff = 100 * day;
const when = age => new Date(now - age).toISOString();
const topic = (id, age) => ({ id, title: "Thread " + id, created_at: when(age) });
const reply = (id, age) => ({
  id, post_type: 1, post_number: 3, topic_id: 7, created_at: when(age), username: "Builder", raw: "发布了更新。",
});
const respond = data => Response.json(data, { headers: { Date: new Date(now).toUTCString() } });
const request = params => GET(new Request("https://example.org/api/nervos-talk?" + params));

test("combined topics go past ten pages and expire on cached reads", async t => {
  t.mock.timers.enable({ apis: ["Date"], now });
  let pages = 0;
  t.mock.method(globalThis, "fetch", async address => {
    const page = Number(new URL(address).searchParams.get("page"));
    pages++;
    return respond({ topic_list: {
      topics: page < 11 ? [topic(100 + page, page * 7 * day)] : [topic(111, cutoff), topic(112, cutoff + 1)],
      more_topics_url: "/more",
    } });
  });
  const read = async () => (await request("scope=combined")).json();
  const first = await read();
  assert.equal(first.collection.complete, true);
  assert.match(first.sources[0].description, /100 days/);
  assert.equal(first.items.length, 12);
  assert.equal(first.items.at(-1).id, "nervos-talk:111");
  t.mock.timers.tick(1);
  assert.equal((await read()).items.length, 11);
  assert.equal(pages, 12);
});

test("the reply timestamp gates old parents and previously translated text, even on a cache hit", async t => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const translations = [];
  t.mock.method(globalThis, "fetch", async address => {
    const { pathname } = new URL(address);
    if (pathname === "/latest.json") {
      return respond({ topic_list: { topics: [{ ...topic(7, 130 * day), last_posted_at: when(cutoff) }] } });
    }
    if (pathname === "/posts.json") return respond({ latest_posts: [reply(901, cutoff), reply(900, cutoff + 1)] });
    translations.push(pathname);
    return respond({ post_translation: { language: "en", translated_content: "<p>Update published.</p>" } });
  });
  const read = async () => (await request("scope=activity")).json();
  const first = await read();
  assert.equal(first.collection.complete, true);
  assert.match(first.sources[0].description, /100 days/);
  assert.equal(first.items[0].id, "nervos-talk:7");
  assert.deepEqual(first.items[0].talkReplies.map(row => row.id), [901]);
  assert.equal((await request("translationPost=900")).status, 404);
  assert.deepEqual(await (await request("translationPost=901")).json(), { summary: "Update published." });
  t.mock.timers.tick(1);
  assert.deepEqual((await read()).items, []);
  assert.equal((await request("translationPost=901")).status, 404);
  assert.deepEqual(translations, ["/babel-reunited/posts/901/translations/en.json"]);
});
