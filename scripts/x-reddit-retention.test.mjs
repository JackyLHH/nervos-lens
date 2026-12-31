import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { gunzipSync } from "node:zlib";

// Exercise both production handlers with an in-memory store and no network.
const blob = `
  export class BlobPreconditionFailedError extends Error {}
  const objects = new Map();
  export const reads = [];
  export const writes = [];
  export const controls = {};
  export async function get(key, options) {
    reads.push({ key, options });
    const raw = objects.get(key);
    if (controls.wait && !options?.headers) await controls.wait;
    return raw && { statusCode: 200, stream: new Response(raw).body, blob: { size: Buffer.byteLength(raw), etag: "W/" + key } };
  }
  export function head(key) { return { etag: key }; }
  export function put(key, raw, options) {
    writes.push({ key, options });
    if (controls.conflict && options) {
      controls.conflict = false;
      throw new BlobPreconditionFailedError();
    }
    objects.set(key, raw);
    return head(key);
  }
  export function reset() { objects.clear(); reads.length = writes.length = 0; controls.wait = controls.conflict = false; }
`;
const nextCache = `
  export const entries = new Map();
  export const invalidations = [];
  export const controls = {};
  export function unstable_cache(read, key, options) {
    return async () => {
      if (controls.readError) throw new Error("Cache read failed");
      const id = JSON.stringify(key);
      if (entries.has(id)) return entries.get(id).value; // Also simulate stale responses.
      const value = await read();
      entries.set(id, { value, tags: options.tags });
      return value;
    };
  }
  export function revalidateTag(tag, profile) {
    if (controls.tagError) throw new Error("Cache unavailable");
    invalidations.push({ tag, profile });
    for (const [key, entry] of entries) if (entry.tags.includes(tag)) entries.delete(key);
  }
  export function reset() { entries.clear(); invalidations.length = 0; controls.readError = controls.tagError = false; }
`;
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "@vercel/blob") return { url: "data:text/javascript," + encodeURIComponent(blob), shortCircuit: true };
    if (name === "next/cache") return { url: "data:text/javascript," + encodeURIComponent(nextCache), shortCircuit: true };
    return next(name.startsWith(".") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const store = await import("@vercel/blob");
const cache = await import("next/cache");
const x = await import("../app/api/grok-x/published/route.ts");
const reddit = await import("../app/api/reddit/route.ts");
hooks.deregister();

const now = Date.parse("2027-01-04T12:00:00Z");
const day = 86_400_000;
const cutoff = 60 * day;
const ago = age => new Date(now - age).toISOString();
const local = "https://example.invalid/";
const cron = { "x-vercel-cron-schedule": "test", Authorization: "Bearer local-test" };
const xPath = "x-approved/snapshot.json";
const redditPath = "nervos-lens/reddit-trial-v1.json";
const stored = async path => new Response((await store.get(path)).stream).json();
const xPost = (id, age) => ({
  source: "x", title: "Post", id: "x:" + id, url: "https://x.com/example/status/" + id,
  publishedAt: ago(age), updatedAt: ago(age),
});
const snapshot = (items, capturedAt = ago(0)) => ({
  asOf: ago(day / 2), capturedAt, items, hasMore: false,
  sources: [{ id: "x", label: "X", status: "active", lastSuccessAt: ago(day / 2) }],
});
const publish = data => x.PUT(new Request(local, {
  method: "PUT", headers: { "X-Nervos-Export-Key": "local-test" }, body: JSON.stringify(data),
}));

let storeId = 0;
test.beforeEach(t => {
  store.reset();
  cache.reset();
  t.mock.timers.enable({ apis: ["Date"], now });
  t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected external request"); });
  const env = {
    CRON_SECRET: "local-test", BLOB_STORE_ID: "store-" + ++storeId, VERCEL_ENV: "production",
    NERVOS_X_EXPORT_SECRET: "local-test", TAVILY_API_KEY: "", SERPAPI_API_KEY: "",
  };
  const saved = process.env;
  process.env = { ...saved, ...env };
  t.after(() => { process.env = saved; });
});

test("X import, public read and scheduled cleanup use 60 days while cards use 1, 7 and 30", async t => {
  const ages = [day, 7 * day, 30 * day, 31 * day, 59 * day, cutoff, cutoff + 1, 99 * day];
  const result = await publish(snapshot(ages.map((age, i) => xPost(i + 1, age))));
  assert.equal((await result.json()).receivedCount, 6);
  assert.equal((await stored(xPath)).items.length, 6);
  const first = await (await x.GET(new Request(local))).json();
  assert.deepEqual(first.counts, { last24Hours: 1, last7Days: 2, last30Days: 3 });
  assert.equal(first.items.length, 6);
  t.mock.timers.tick(1);
  assert.equal((await (await x.GET(new Request(local))).json()).items.length, 5);
  const pruned = await x.GET(new Request(local, { headers: cron }));
  assert.equal((await pruned.json()).removed, 1);
  assert.equal((await stored(xPath)).items.length, 5);
});

test("X accepts a multi-batch snapshot and a newer authoritative replacement can remove older posts", async t => {
  const large = Array.from({ length: 6000 }, (_, i) => xPost(i + 1, (1 + i % 59) * day));
  assert.equal((await publish(snapshot(large))).status, 200);
  assert.equal((await stored(xPath)).items.length, 6000);
  assert.equal((await publish(snapshot([...large, xPost(6001, day)]))).status, 400);
  t.mock.timers.tick(1);
  assert.equal((await publish(snapshot([large[0]], ago(-1)))).status, 200);
  assert.equal((await stored(xPath)).items.length, 1);
});

test("truncation outside the 30-day window does not freeze card counts", async t => {
  const countsAtCapture = { last24Hours: 3, last7Days: 8, last30Days: 10 };
  const source = { ...snapshot([xPost(1, day / 2)]), hasMore: true, collection: { lastCollectedAt: ago(0), countsAtCapture } };
  await store.put(xPath, JSON.stringify(source));
  assert.deepEqual((await (await x.GET(new Request(local))).json()).counts, countsAtCapture);
  source.items.push(xPost(2, 31 * day));
  await store.put(xPath, JSON.stringify(source));
  t.mock.timers.tick(300_000);
  const current = await (await x.GET(new Request(local))).json();
  assert.equal(current.hasMore, true);
  assert.equal(current.countsAsOf, null);
  assert.deepEqual(current.counts, { last24Hours: 1, last7Days: 1, last30Days: 1 });
});

test("Reddit backfill and legacy snapshots expire on the same rolling boundary, even while paused", async t => {
  const { items, searchCoverage, pendingReviews } = await readReddit();
  assert.equal(searchCoverage, "unknown");
  assert.equal(pendingReviews, null); // No real snapshot yet.
  assert.ok(items.length > 0 && items.some(item => Date.parse(item.publishedAt) < now - 30 * day));
  const edge = [cutoff, cutoff + 1].map((age, i) => ({ ...items[i], publishedAt: ago(age), updatedAt: ago(age) }));
  await store.put(redditPath, JSON.stringify({
    items: edge, runs: [{ status: "success", startedAt: ago(day), finishedAt: ago(day) }],
  }));
  assert.equal((await (await reddit.GET(new Request(local))).json()).items.length, 1);
  await reddit.GET(new Request(local, { headers: cron }));
  assert.equal((await stored(redditPath)).items.length, 1);
  t.mock.timers.tick(1);
  process.env.TAVILY_API_KEY = "local-test";
  t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 432 }));
  const paused = await reddit.GET(new Request(local, { headers: cron }));
  assert.equal((await paused.json()).status, "quota-paused");
  assert.equal((await readReddit()).searchCoverage, "limited");
  assert.equal((await stored(redditPath)).items.length, 0);
});

test("legacy 100-day snapshots remain readable and are pruned on authenticated cleanup", async () => {
  const { items } = await (await reddit.GET(new Request(local))).json();
  const runs = Array.from({ length: 200 }, (_, i) => {
    const time = ago((200 - i) * day / 2);
    return { status: "success", startedAt: time, finishedAt: time };
  });
  const previous = { ...items[0], publishedAt: ago(90 * day), updatedAt: ago(90 * day) };
  await store.put(redditPath, JSON.stringify({ items: [items[1], previous], runs }));
  await store.put(xPath, JSON.stringify(snapshot([xPost(1, day), xPost(2, 90 * day)])));
  assert.deepEqual((await readX()).items.map(item => item.id), ["x:1"]);
  const feed = await readReddit();
  assert.equal(feed.status, "active");
  assert.equal(feed.searchCoverage, "unknown");
  assert.deepEqual(feed.items.map(item => item.id), [items[1].id]);
  assert.equal((await stored(xPath)).items.length, 2);
  assert.equal((await stored(redditPath)).items.length, 2);
  assert.equal((await x.GET(new Request(local, { headers: cron }))).status, 200);
  assert.equal((await reddit.GET(new Request(local, { headers: cron }))).status, 200);
  assert.equal((await stored(xPath)).items.length, 1);
  const saved = await stored(redditPath);
  assert.equal(saved.items.length, 1);
  assert.equal(saved.runs.length, 120);
  assert.equal(saved.pilotStartedAt, runs[0].startedAt);
  assert.equal(saved.lastCollectedAt, runs.at(-1).finishedAt);
});

test("Reddit resumes after a long pause without extra queries or reintroducing expired dates", async t => {
  const start = ago(105 * day);
  await store.put(redditPath, JSON.stringify({
    items: [], runs: [{ status: "success", startedAt: start, finishedAt: start }],
  }));
  process.env.TAVILY_API_KEY = "local-test";
  const searches = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (url === "https://api.tavily.com/usage") return Response.json({
      account: { current_plan: "Researcher", plan_limit: 100, plan_usage: 1 }, key: { limit: null, usage: 1 },
    });
    searches.push(JSON.parse(init.body).start_date);
    return Response.json({ results: [59, 60, 99].map(age => ({
      url: "https://www.reddit.com/r/NervosNetwork/comments/ab" + age + "/",
      title: "Nervos Network Fiber Network blockchain", published_date: ago(age * day),
    })) });
  });
  const result = await reddit.GET(new Request(local, { headers: cron }));
  assert.equal((await result.json()).status, "success");
  assert.deepEqual(searches, Array(4).fill(ago(cutoff).slice(0, 10)));
  assert.deepEqual((await stored(redditPath)).items.map(row => row.id), ["reddit:ab59"]);
});

const readX = async () => (await x.GET(new Request(local))).json();
const readReddit = async () => (await reddit.GET(new Request(local))).json();
test("only successful Reddit searches mark the preceding complete UTC day, once per date", async () => {
  const run = (age, status, completedSearches) => ({
    status, startedAt: ago(age), finishedAt: ago(age), completedSearches, private: "hidden",
  });
  await store.put(redditPath, JSON.stringify({ items: [], runs: [
    run(cutoff, "success", 7), run(5 * day, "success"), run(4 * day, "success", 0),
    run(3 * day, "quota-paused", 2), run(2 * day, "failed", 1), run(day, "running", 1),
    run(day / 2, "success", 4), run(0, "success", 7),
  ] }));
  const result = await readReddit();
  assert.deepEqual(result.searchedDays, ["2027-01-03"]);
  assert.equal(result.runs, undefined);
  assert.ok(!JSON.stringify(result).includes("hidden"));
});

const seedReddit = async () => {
  const item = {
    source: "reddit", id: "reddit:abc", url: "https://www.reddit.com/r/NervosNetwork/comments/abc/",
    subreddit: "NervosNetwork", title: "A post", publishedAt: ago(day / 2), updatedAt: ago(day / 2), private: "hidden",
  };
  await store.put(redditPath, JSON.stringify({
    items: [item], runs: [{ status: "success", startedAt: ago(day), finishedAt: ago(day), private: "hidden" }],
  }));
};

for (const credits of [1, 2, 3]) {
  test(`a ${credits}-credit partial pass keeps posts and the last complete Reddit cursor until recovery`, async t => {
    const last = ago(12 * day);
    await store.put(redditPath, JSON.stringify({
      items: [], lastCollectedAt: ago(day),
      runs: [{ status: "success", startedAt: last, finishedAt: last },
        { status: "quota-paused", startedAt: ago(day), finishedAt: ago(day) }],
    }));
    process.env.TAVILY_API_KEY = "local-test";
    const starts = [];
    let remaining = credits;
    const item = {
      url: "https://www.reddit.com/r/NervosNetwork/comments/abc/",
      published_date: ago(day), title: "CKB Nervos Network blockchain", content: "private text",
    };
    globalThis.fetch.mock.mockImplementation(async (url, init) => {
      if (url === "https://api.tavily.com/usage") return Response.json({
        account: { current_plan: "Researcher", plan_limit: 100, plan_usage: 0 },
        key: { limit: 100, usage: 100 - remaining },
      });
      starts.push(JSON.parse(init.body).start_date);
      return Response.json({ results: [
        item, { ...item, published_date: null }, { ...item, url: "https://example.invalid/" },
        { ...item, published_date: ago(30 * day) },
      ] });
    });
    const run = async () => (await reddit.GET(new Request(local, { headers: cron }))).json();
    const expected = { completedSearches: credits, returned: 4 * credits, dated: 2 * credits, found: 1, added: 1 };
    assert.deepEqual(await run(), { status: "quota-paused", ...expected });
    const partial = await readReddit();
    assert.equal(partial.status, "paused");
    assert.equal(partial.lastCollectedAt, last);
    assert.deepEqual(partial.lastSearch, expected);
    assert.equal(partial.items.length, 1);
    assert.doesNotMatch(JSON.stringify(partial), /private text|local-test|startedAt/);
    assert.equal((await run()).status, "already-attempted");
    assert.deepEqual(starts, Array(credits).fill(last.slice(0, 10)));

    remaining = 4;
    t.mock.timers.tick(day);
    assert.deepEqual(await run(), { status: "success", completedSearches: 4, returned: 16, dated: 8, found: 1, added: 0 });
    assert.deepEqual(starts.slice(credits), Array(4).fill(last.slice(0, 10)));
    const recovered = await readReddit();
    assert.equal(recovered.status, "active");
    assert.equal(recovered.lastCollectedAt, new Date(Date.now()).toISOString());
    assert.equal(recovered.items.length, 1);
    assert.equal((await stored(redditPath)).runs.at(-2).returned, credits * 4);
  });
}

test("quota rejection during the first pass preserves the original week for a later full search", async t => {
  process.env.TAVILY_API_KEY = "local-test";
  const dates = [];
  globalThis.fetch.mock.mockImplementation(async (url, init) => {
    if (url === "https://api.tavily.com/usage") return Response.json({
      account: { current_plan: "Researcher", plan_limit: 100, plan_usage: 0 }, key: { limit: null, usage: 0 },
    });
    dates.push(JSON.parse(init.body).start_date);
    return dates.length === 2 ? Response.json({}, { status: 433 }) : Response.json({ results: [] });
  });
  const run = async () => (await reddit.GET(new Request(local, { headers: cron }))).json();
  assert.equal((await run()).status, "quota-paused");
  const partial = await stored(redditPath);
  assert.equal(partial.lastCollectedAt, undefined);
  assert.deepEqual((await readReddit()).lastSearch, { completedSearches: 3, returned: 0, dated: 0, found: 0, added: 0 });
  // A legacy interrupted first pass could leave a cursor despite no full pass.
  await store.put(redditPath, JSON.stringify({ ...partial, lastCollectedAt: partial.runs[0].finishedAt }));
  t.mock.timers.tick(10 * day);
  assert.equal((await run()).status, "success");
  assert.deepEqual(dates, Array(8).fill(ago(7 * day).slice(0, 10)));
});

test("parallel visits share one read per source, with private fields and ETags excluded", async t => {
  await store.put(xPath, JSON.stringify(snapshot([{ ...xPost(1, day), private: "hidden", title: "原文" }])));
  await seedReddit();
  const [xs, threads] = await Promise.all([
    Promise.all(Array.from({ length: 20 }, readX)), Promise.all(Array.from({ length: 20 }, readReddit)),
  ]);
  assert.ok(xs.every(result => result.items[0].title === "English summary unavailable"));
  assert.ok(threads.every(result => result.items[0].source === "reddit"));
  assert.equal(threads[0].lastSearch, null);
  assert.equal(store.reads.length, 2);
  assert.equal(cache.entries.size, 2);
  for (const [key, { value }] of cache.entries) {
    const data = gunzipSync(Buffer.from(value.body, "base64")).toString();
    assert.doesNotMatch(data, /hidden|etag|原文|"runs"|x-approved|reddit-trial/i);
    assert.ok(!key.includes(process.env.BLOB_STORE_ID));
  }
  t.mock.timers.tick(20_000);
  assert.equal((await readX()).counts.last24Hours, 0);
  assert.equal((await reddit.GET(new Request(local))).headers.get("Cache-Control"), "no-store");
  assert.equal(store.reads.length, 2);
  process.env.BLOB_STORE_ID = "other-store";
  await readX();
  assert.equal(store.reads.length, 3);
});

test("new X snapshots invalidate only X, and ETag retries always bypass public reads", async () => {
  await store.put(xPath, JSON.stringify(snapshot([xPost(1, day)], ago(1))));
  await seedReddit();
  await Promise.all([readX(), readReddit()]);
  store.controls.conflict = true;
  assert.equal((await publish(snapshot([xPost(2, day)]))).status, 200);
  assert.equal(store.reads.filter(r => r.options?.headers?.["Accept-Encoding"] === "identity").length, 2);
  assert.equal(store.writes.at(-1).options.ifMatch, xPath);
  assert.equal(cache.invalidations.length, 1);
  assert.deepEqual(cache.invalidations[0].profile, { expire: 0 });
  assert.equal(cache.entries.size, 1);
  assert.equal((await readX()).items[0].id, "x:2");
  assert.equal((await readReddit()).items[0].id, "reddit:abc");
  assert.equal(store.reads.filter(r => r.key === redditPath).length, 1);
});

test("a slow read cannot repopulate the cache after a newer write", async () => {
  await store.put(xPath, JSON.stringify(snapshot([xPost(1, day)], ago(1))));
  const { promise, resolve } = Promise.withResolvers();
  store.controls.wait = promise;
  const pending = readX();
  assert.equal(store.reads.length, 1);
  assert.equal((await publish(snapshot([xPost(2, day)]))).status, 200);
  resolve();
  assert.equal((await pending).items[0].id, "x:2");
  assert.equal((await readX()).items[0].id, "x:2");
});

test("Reddit collection bypasses reads, invalidates the claim and final state and still requires authentication", async () => {
  await seedReddit();
  process.env.TAVILY_API_KEY = "local-test";
  assert.equal((await readReddit()).status, "active");
  assert.equal((await reddit.GET(new Request(local + "?refresh=1"))).status, 401);
  assert.equal((await x.GET(new Request(local, { headers: { "x-vercel-cron-schedule": "test" } }))).status, 401);
  assert.equal(store.reads.length, 1);
  globalThis.fetch.mock.mockImplementation(async () => Response.json({}, { status: 432 }));
  const result = await reddit.GET(new Request(local, { headers: cron }));
  assert.equal((await result.json()).status, "quota-paused");
  assert.equal(store.reads.length, 2);
  assert.equal(cache.invalidations.length, 2);
  assert.equal((await readReddit()).status, "paused");
  assert.equal(store.reads.length, 3);
});

test("failed or expired reads use normal degraded responses and recover immediately", async t => {
  await store.put(xPath, JSON.stringify(snapshot([xPost(1, day)])));
  await seedReddit();
  await Promise.all([readX(), readReddit()]);
  t.mock.timers.tick(300_000);
  await store.put(xPath, "invalid");
  await store.put(redditPath, "invalid");
  assert.equal((await x.GET(new Request(local))).status, 503);
  const degraded = await readReddit();
  assert.equal(degraded.status, "degraded");
  assert.equal(degraded.searchCoverage, "unknown");
  assert.equal(degraded.pendingReviews, null);
  assert.equal(degraded.coverageLimited, true);
  await store.put(xPath, JSON.stringify(snapshot([xPost(2, day)])));
  await seedReddit();
  assert.equal((await readX()).items[0].id, "x:2");
  assert.equal((await readReddit()).status, "active");
});

test("cache outages cannot block valid writes or duplicate a failed Blob read", async () => {
  cache.controls.readError = true;
  await store.put(xPath, "invalid");
  assert.equal((await x.GET(new Request(local))).status, 503);
  assert.equal(store.reads.length, 1);
  await store.put(xPath, JSON.stringify(snapshot([xPost(1, day)], ago(1))));
  assert.equal((await readX()).items[0].id, "x:1");
  cache.controls.tagError = true;
  assert.equal((await publish(snapshot([xPost(2, day)]))).status, 200);
  assert.equal((await readX()).items[0].id, "x:2");
});

const { signRedditReview } = await import("../lib/reddit-review-auth.ts");
const reviewerKey = "ab".repeat(32);
function review(action, rows, sign = body => signRedditReview(reviewerKey, body)) {
  const body = JSON.stringify({ action, rows });
  return reddit.POST(new Request(local, {
    method: "POST", body, headers: { "x-reddit-review": sign(body), "content-length": String(Buffer.byteLength(body)) },
  }));
}
const reviewed = { url: "https://www.reddit.com/r/NervosNetwork/comments/abc/ckb/",
  title: "Nervos Network update", published: ago(day).slice(0,10), score: 4 };

test("web review requires a current production signature covering the exact request", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  assert.equal((await review("queue", undefined, () => "")).status, 401);
  assert.equal((await review("queue", undefined, b => signRedditReview(reviewerKey, b, Date.now()-91_000))).status, 401);
  assert.equal((await review("apply", [reviewed], () => signRedditReview(reviewerKey, '{"action":"queue"}'))).status, 401);
  process.env.VERCEL_ENV = "preview";
  assert.equal((await review("apply", [reviewed])).status, 403);
  assert.equal(store.reads.length, 0);
  assert.equal(store.writes.length, 0);
});

test("verified metadata upgrades estimates once, preserving the Tavily cursor and private queue", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const dated = ago(day * 1.5);
  const runs = [2,1].map(age => ({ startedAt: ago(age*day), finishedAt: ago(age*day), status: "success",
    completedSearches:4, returned:0, dated:0, found:0, added:0, candidateUrls:[reviewed.url.replace("abc", "def")] }));
  await store.put(redditPath, JSON.stringify({ runs, items: [
    { ...reviewed, url: reviewed.url, id:"reddit:abc", source:"reddit", subreddit:"NervosNetwork",
      publishedAt:dated, updatedAt:dated, publishedAtEstimated:true, replyCount:3 },
  ] }));
  const before = await readReddit();
  assert.equal(before.pendingReviews, 2);
  assert.equal(before.coverageLimited, true);
  assert.doesNotMatch(JSON.stringify(before),/candidateUrls|comments\/def/);
  const q = await (await review("queue")).json();
  assert.deepEqual(q.estimated, [reviewed.url.replace("ckb/", "")]);
  assert.equal(q.undated.length, 1);
  const rows = [reviewed, { ...reviewed, url: reviewed.url.replace("abc", "def"), score: 0 },
    { ...reviewed, url: reviewed.url.replace("abc", "DEF") + "?utm_source=test", score: 0 }];
  assert.equal((await review("plan", rows)).status, 200);
  assert.equal((await readReddit()).items.length, 1);
  const saved = await (await review("apply", rows)).json();
  assert.deepEqual(saved, { action:"apply", added:1, updated:1, ids:["reddit:abc", "reddit:def"] });
  assert.equal(store.writes.at(-1).options.ifMatch, redditPath);
  const after = await readReddit();
  assert.equal(after.lastCollectedAt, before.lastCollectedAt);
  assert.equal(after.pendingReviews, 0);
  assert.equal(after.searchCoverage, "limited");
  assert.equal(after.coverageLimited, true);
  assert.deepEqual((await stored(redditPath)).runs, runs);
  assert.equal(after.items.length, 2);
  assert.equal(after.items[0].publishedAtEstimated, false);
  assert.equal(after.items[0].publishedAtPrecision, "day");
  assert.equal(after.items[0].replyCount, 3);
  assert.equal(after.items[1].replyCount, null);
  assert.equal(after.items[1].score, 0);
  assert.deepEqual(await (await review("queue")).json(), { estimated:[], undated:[] });
  const writes = store.writes.length;
  assert.equal((await (await review("apply", rows)).json()).updated, 0);
  assert.equal(store.writes.length, writes);
  const exact = { ...reviewed, published:ago(day), score:7 };
  assert.equal((await review("apply", [exact])).status, 200);
  await review("apply", [{ ...reviewed, score:null }]);
  const [first] = (await readReddit()).items;
  assert.equal(first.publishedAtPrecision, "time");
  assert.equal(first.score, 7);
});

test("review fails closed on conflicts, invalid data, an active collection or racing writes", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  await seedReddit();
  for (const patch of [{ url:"https://example.invalid/" }, { published:"2026-02-30" }, { published:ago(-day) },
    { published:ago(cutoff+1) }, { score:3.5 }, { replyCount:-1 }, { text:"Private" }, { published:ago(day*2) }]) {
    assert.equal((await review("apply", [reviewed, { ...reviewed, ...patch }])).status, 400);
  }
  store.controls.conflict = true;
  assert.equal((await review("apply", [reviewed])).status, 409);
  await store.put(redditPath, JSON.stringify({ runs:[{ startedAt:ago(0), status:"running" }], items:[] }));
  assert.equal((await review("apply", [reviewed])).status, 409);
  assert.equal((await stored(redditPath)).items.length, 0);
});

test("regular Tavily searches overlap seven UTC days and do not downgrade verified records", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  await seedReddit();
  assert.equal((await review("apply", [reviewed])).status, 200);
  process.env.TAVILY_API_KEY = "local-test";
  const starts = [];
  t.mock.method(globalThis,"fetch",async (url,init) => {
    if (url.endsWith("/usage")) return Response.json({
      account:{ current_plan:"Researcher", plan_limit:100, plan_usage:1 }, key:{ limit:null, usage:1 },
    });
    starts.push(JSON.parse(init.body).start_date);
    return Response.json({ results:[{ ...reviewed, published_date:ago(0) }, { ...reviewed, url:reviewed.url.replace("abc","xyz") }] });
  });
  assert.equal((await reddit.GET(new Request(local,{headers:cron}))).status,200);
  assert.deepEqual(starts,Array(4).fill(ago(7*day).slice(0,10)));
  const feed = await readReddit();
  assert.equal(feed.items.length,1);
  assert.equal(feed.items[0].score,4);
  assert.equal(feed.coverageLimited,true);
  assert.deepEqual((await (await review("queue")).json()).undated,["https://www.reddit.com/r/NervosNetwork/comments/xyz/"]);
});

const runReddit = async () => (await reddit.GET(new Request(local, { headers: cron }))).json();
const googlePost = (id, date = "Jan 3, 2027") => ({
  title: "Nervos Network CKB blockchain", link: reviewed.url.replace("abc", id),
  date, snippet: "private excerpt",
});

function mockRedditProviders() {
  process.env.TAVILY_API_KEY = "private-tavily";
  process.env.SERPAPI_API_KEY = "private-serpapi";
  const scenario = {
    tavily: [], serpapi: [], tavilyCredits: 100, serpapiCredits: 250,
    tavilyStarts: [], googleRanges: [], calls: 0,
  };
  globalThis.fetch.mock.mockImplementation(async (endpoint, init) => {
    const url = new URL(String(endpoint));
    scenario.calls++;
    if (url.hostname === "api.tavily.com") {
      if (url.pathname === "/usage") return Response.json({
        account: { current_plan: "Researcher", plan_limit: scenario.tavilyCredits, plan_usage: 0 },
        key: { limit: null, usage: 0 },
      });
      const results = scenario.tavilyBatches?.[scenario.tavilyStarts.length] ?? scenario.tavily;
      scenario.tavilyStarts.push(JSON.parse(init.body).start_date);
      await scenario.wait;
      return Response.json({ results });
    }
    if (url.hostname !== "serpapi.com" || url.searchParams.get("api_key") !== process.env.SERPAPI_API_KEY) {
      throw new Error("Unexpected provider request");
    }
    if (url.pathname === "/account") return Response.json({
      api_key: process.env.SERPAPI_API_KEY, account_email: "private@example.invalid",
      account_status: "Active", plan_id: "free", plan_name: "Free Plan", plan_monthly_price: 0,
      searches_per_month: 250, plan_searches_left: scenario.serpapiCredits, total_searches_left: scenario.serpapiCredits,
      account_rate_limit_per_hour: 50, this_hour_searches: 0,
    });
    if (url.pathname !== "/search.json") throw new Error("Unexpected SerpApi endpoint");
    const results = scenario.serpapiBatches?.[scenario.googleRanges.length] ?? scenario.serpapi;
    scenario.googleRanges.push(url.searchParams.get("tbs"));
    await scenario.wait;
    if (scenario.timeoutCommunity && url.searchParams.get("q") === "site:reddit.com/r/NervosNetwork/comments/") {
      throw new DOMException("Timeout at " + url, "TimeoutError");
    }
    if (scenario.failGoogle) throw new Error("Network failure at " + url);
    return Response.json({ search_metadata: { status: "Success" }, organic_results: results });
  });
  return scenario;
}

test("both providers search concurrently under one claim and merge IDs without changing reviewed metadata", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  await seedReddit();
  await review("apply", [{ ...reviewed, replyCount: 7 }]);
  const checked = (await readReddit()).items[0];
  const mock = mockRedditProviders();
  mock.tavily = ["abc", "def"].map(id => ({
    url: reviewed.url.replace("abc", id), title: "Nervos Network CKB", published_date: ago(day),
  }));
  mock.serpapi = [googlePost("abc", "Jan 2, 2027"), googlePost("DEF"), googlePost("ghi"), googlePost("jkl", "1 day ago")];
  // Hold both searches open so a sequential implementation cannot pass this check.
  const gate = Promise.withResolvers();
  mock.wait = gate.promise;
  const pending = runReddit();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(mock.tavilyStarts.length > 0 && mock.googleRanges.length > 0);
    assert.equal((await runReddit()).status, "already-attempted");
  } finally {
    gate.resolve();
  }
  const result = await pending;
  assert.equal(result.status, "success");
  assert.equal((await runReddit()).status, "already-attempted");
  assert.equal(mock.calls, 2 + 4 + 3);
  const feed = await readReddit();
  assert.equal(feed.providers.tavily.status, "success");
  assert.equal(feed.providers.serpapi.status, "success");
  assert.equal(feed.searchCoverage, "normal");
  assert.equal(feed.pendingReviews, 3);
  assert.equal(feed.coverageLimited, true);
  assert.equal(feed.lastSearch.completedSearches, 7);
  assert.equal(feed.lastSearch.added, 2);
  assert.deepEqual(feed.items.map(row => row.id).sort(), ["reddit:abc", "reddit:def", "reddit:ghi"]);
  assert.deepEqual(feed.items.find(row => row.id === checked.id), checked);
  assert.equal(feed.items.find(row => row.id === "reddit:ghi").publishedAtEstimated, true);
  assert.deepEqual((await (await review("queue")).json()).undated, [googlePost("jkl").link.replace("ckb/", "")]);
  assert.doesNotMatch(JSON.stringify([feed, result]), /jkl|candidateUrls/);
  assert.doesNotMatch(JSON.stringify([feed, result, await stored(redditPath)]), /private-|private@|private excerpt|api_key/);
});

test("overlapping search hits and undated variants of existing Reddit links leave verified records intact", async t => {
  t.mock.timers.setTime(Date.parse("2026-12-22T09:18:00Z"));
  const mock = mockRedditProviders();
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const rows = [["1ynu85m", "2026-12-18"], ["1yq5mjw", "2026-12-21"]].map(([id, published]) =>
    ({ ...reviewed, published, url: reviewed.url.replace("abc", id) }));
  await store.put(redditPath, JSON.stringify({ items: [], runs: [
    { status: "success", startedAt: rows[0].published, finishedAt: rows[0].published },
  ] }));
  assert.equal((await review("apply", rows)).status, 200);
  const before = (await readReddit()).items;
  mock.tavily = rows.map(row => ({ ...row, published_date: "2026-12-22" }));
  mock.serpapi = [googlePost("1YNU85M", "Dec 18, 2026"), googlePost("1yq5mjw", "yesterday")];
  const result = await runReddit();
  const after = await readReddit();
  assert.equal(after.providers.tavily.found, 2);
  assert.equal(after.providers.serpapi.found, 1);
  assert.equal(result.found, 2);
  assert.equal(result.added, 0);
  assert.equal(after.searchCoverage, "normal");
  assert.equal(after.pendingReviews, 0);
  assert.equal(after.coverageLimited, false);
  assert.deepEqual(after.items, before);
  assert.deepEqual(await (await review("queue")).json(), { undated: [], estimated: [] });
});

const threadUrl = id => reviewed.url.replace("abc/ckb/", id + "/");

test("two empty searches limit coverage independently of reviews, and hits on known posts restore it", async t => {
  const mock = mockRedditProviders();
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  await seedReddit();
  assert.equal((await review("apply", [reviewed])).status, 200);
  assert.equal((await runReddit()).returned, 0);
  t.mock.timers.tick(day / 2);
  assert.equal((await runReddit()).returned, 0);
  const empty = await readReddit();
  assert.equal(empty.pendingReviews, 0);
  assert.equal(empty.searchCoverage, "limited");
  assert.equal(empty.coverageLimited, true);

  t.mock.timers.tick(day / 2);
  mock.tavily = [{ ...reviewed, published_date: reviewed.published }];
  mock.serpapi = [googlePost("abc")];
  assert.equal((await runReddit()).added, 0);
  const recovered = await readReddit();
  assert.equal(recovered.searchCoverage, "normal");
  assert.equal(recovered.coverageLimited, false);
});

test("signed decisions keep web links private, deduplicate rediscovery and yield to verified imports", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  const excluded = threadUrl("skip123");
  const pending = threadUrl("web456");
  mock.tavily = [{ url: excluded, title: reviewed.title }];
  mock.serpapi = [googlePost("SKIP123", "yesterday")];
  await runReddit();
  const before = await readReddit();
  assert.equal(before.pendingReviews, 1);
  assert.equal(before.searchCoverage, "normal");
  const decisions = [
    { url: excluded, status: "excluded" },
    { url: threadUrl("WEB456") + "slug/?utm_source=private", status: "pending" },
  ];
  const writes = store.writes.length;
  const plan = await review("decisions-plan", decisions);
  assert.equal(plan.status, 200);
  assert.equal((await plan.json()).pendingReviews, 1);
  assert.equal(store.writes.length, writes);
  assert.deepEqual(await (await review("queue")).json(), { undated: [excluded], estimated: [] });

  assert.equal((await review("decisions-apply", decisions)).status, 200);
  assert.equal(store.writes.at(-1).options.ifMatch, redditPath);
  assert.deepEqual(await (await review("queue")).json(), { undated: [pending], estimated: [] });
  const after = await readReddit();
  assert.equal(after.pendingReviews, 1);
  assert.equal(after.coverageLimited, true);
  assert.equal(after.lastCollectedAt, before.lastCollectedAt);
  assert.equal(after.lastWebImportAt, before.lastWebImportAt);
  assert.deepEqual(after.items, before.items);
  const privateFields = /skip123|web456|candidateUrls|decisions|excluded|utm_source/i;
  assert.doesNotMatch(JSON.stringify(after), privateFields);
  for (const { value } of cache.entries.values()) {
    assert.doesNotMatch(gunzipSync(Buffer.from(value.body, "base64")).toString(), privateFields);
  }

  t.mock.timers.tick(day / 2);
  mock.serpapi.push(googlePost("web456", "yesterday"));
  const result = await runReddit();
  assert.deepEqual(await (await review("queue")).json(), { undated: [pending], estimated: [] });
  const repeated = await readReddit();
  assert.equal(repeated.pendingReviews, 1);
  assert.doesNotMatch(JSON.stringify([result, repeated]), privateFields);

  assert.equal((await review("apply", [{ ...reviewed, url: pending }])).status, 200);
  assert.deepEqual(await (await review("queue")).json(), { undated: [], estimated: [] });
  const verified = await readReddit();
  assert.equal(verified.items.find(item => item.url === pending).publishedAtEstimated, false);
  assert.equal(verified.pendingReviews, 0);
  assert.equal(verified.searchCoverage, "normal");
  assert.equal(verified.coverageLimited, false);
});

test("excluding an estimate clears the last pending review even if both providers find it again", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  mock.tavily = [{ ...reviewed, published_date: reviewed.published }];
  mock.serpapi = [googlePost("ABC")];
  await runReddit();
  const url = threadUrl("abc");
  assert.deepEqual(await (await review("queue")).json(), { undated: [], estimated: [url] });
  const before = await readReddit();
  assert.equal(before.pendingReviews, 1);
  assert.equal(before.searchCoverage, "normal");
  assert.equal(before.coverageLimited, true);
  assert.equal((await review("decisions-apply", [{ url, status: "excluded" }])).status, 200);
  assert.equal((await readReddit()).pendingReviews, 0);
  t.mock.timers.tick(day / 2);
  await runReddit();
  const after = await readReddit();
  assert.deepEqual(after.items, before.items.filter(item => item.url !== url));
  assert.equal(after.pendingReviews, 0);
  assert.equal(after.coverageLimited, false);
  assert.deepEqual(await (await review("queue")).json(), { undated: [], estimated: [] });
});

test("repeating a manual pending decision does not restart its seven-day UTC window", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  await seedReddit();
  const pending = { url: threadUrl("manual1"), status: "pending" };
  assert.equal((await review("decisions-apply", [pending])).status, 200);
  t.mock.timers.tick(7 * day);
  const repeated = await review("decisions-apply", [pending]);
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).changed, 0);
  assert.deepEqual((await (await review("queue")).json()).undated, [pending.url]);
  t.mock.timers.tick(day / 2);
  assert.deepEqual(await (await review("queue")).json(), { undated: [], estimated: [] });
  assert.equal((await readReddit()).pendingReviews, 0);
});

test("decisions reject invalid signatures, private fields, verified exclusions and concurrent writes", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const pending = { url: threadUrl("web456"), status: "pending" };
  for (const action of ["decisions-plan", "decisions-apply"]) {
    assert.equal((await review(action, [pending], () => signRedditReview(reviewerKey, '{"action":"queue"}'))).status, 401);
  }
  assert.equal(store.reads.length, 0);
  await seedReddit();
  assert.equal((await review("apply", [reviewed])).status, 200);
  const before = await stored(redditPath);
  const writes = store.writes.length;
  for (const patch of [
    { author: "private" }, { text: "private" }, { title: "private" }, { status: "verified" },
    { url: "https://example.invalid/" }, { url: threadUrl("WEB456") }, { status: "excluded" },
    { url: threadUrl("ABC"), status: "excluded" }, { url: reviewed.url, status: "pending" },
  ]) {
    const rows = [pending, { ...pending, url: threadUrl("other"), ...patch }];
    assert.equal((await review("decisions-apply", rows)).status, 400);
  }
  assert.equal(store.writes.length, writes);
  store.controls.conflict = true;
  assert.equal((await review("decisions-apply", [pending])).status, 409);
  assert.deepEqual(await stored(redditPath), before);
  const active = { ...before, runs: [...before.runs, { startedAt: ago(0), status: "running" }] };
  await store.put(redditPath, JSON.stringify(active));
  assert.equal((await review("decisions-apply", [pending])).status, 409);
  assert.deepEqual(await stored(redditPath), active);
});

test("irrelevant dated hits cannot drop undated community candidates, but expired and future dates still exclude them", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  const title = "Voting is open";
  const hit = (id, age) => ({ url: threadUrl(id), title, published_date: age == null ? null : ago(age * day) });
  // The community query accepts these titles. The keyword queries reject them.
  mock.tavilyBatches = [
    ["same", "cross", "expired1", "expired2", "future1", "future2"].map(id => hit(id)),
    [hit("same", 1), hit("expired1", 8), hit("future1", -1)],
  ];
  mock.serpapiBatches = [[], [
    { ...googlePost("CROSS"), title },
    { ...googlePost("expired2", "Dec 27, 2026"), title },
    { ...googlePost("future2", "Jan 5, 2027"), title },
  ]];
  const result = await runReddit();
  assert.equal(result.completedSearches, 7);
  assert.equal(result.added, 0);
  const queue = await (await review("queue")).json();
  assert.deepEqual(queue.undated.sort(), [threadUrl("cross"), threadUrl("same")]);
  assert.deepEqual(queue.estimated, []);
  assert.equal((await readReddit()).coverageLimited, true);
});

test("twenty known IDs leave room for later candidates and shared links enter the private queue only once", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const log = t.mock.method(console, "info", () => {});
  const mock = mockRedditProviders();
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...reviewed, url: threadUrl("known" + i) }));
  await store.put(redditPath, JSON.stringify({ items: [], runs: [
    { startedAt: ago(day), finishedAt: ago(day), status: "success" },
  ] }));
  assert.equal((await review("apply", rows)).status, 200);
  const before = (await readReddit()).items;
  mock.tavilyBatches = [rows, ["fresh", "shared"].map(id => ({ url: threadUrl(id), title: reviewed.title }))];
  mock.serpapi = [googlePost("SHARED", "yesterday")];
  assert.equal((await runReddit()).added, 0);
  const expected = [threadUrl("fresh"), threadUrl("shared")];
  assert.deepEqual((await stored(redditPath)).runs.at(-1).candidateUrls.sort(), expected);
  assert.deepEqual((await (await review("queue")).json()).undated.sort(), expected);
  assert.deepEqual((await readReddit()).items, before);
  const [, counts] = log.mock.calls.find(call => call.arguments[0] === "Reddit collection counts").arguments;
  assert.deepEqual(JSON.parse(counts), {
    mode: "scheduled", tavilyReturned: 22, serpapiReturned: 3, uniqueMatches: 22, overlapIncludingUndated: 1,
    alreadyStored: 20, queued: 2, truncated: 0, added: 0,
  });
});

test("each provider can fill twenty candidate slots after cross-provider duplicate removal", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  const ids = prefix => Array.from({ length: 20 }, (_, i) => prefix + i);
  const shared = ids("shared");
  mock.tavily = shared.map(id => ({ url: threadUrl(id), title: reviewed.title }));
  const google = [...shared.slice(0, 9), ...ids("extra"), "overflow"].map(id => ({
    ...googlePost(id, "yesterday"), title: "Fiber Network on CKB blockchain",
  }));
  mock.serpapiBatches = [google.slice(0, 10), google.slice(10, 20), google.slice(20)];
  assert.equal((await runReddit()).added, 0);
  const queue = await (await review("queue")).json();
  assert.deepEqual(queue.undated.sort(), [...shared, ...ids("extra")].map(threadUrl).sort());
});

test("a SerpApi community timeout is redacted and recovers next slot without extra searches", async t => {
  const mock = mockRedditProviders();
  const warn = t.mock.method(console, "warn", () => {});
  mock.timeoutCommunity = true;
  mock.serpapi = [googlePost("abc")];
  const outcome = await runReddit();
  const feed = await readReddit();
  assert.equal(feed.status, "active");
  assert.equal(feed.searchCoverage, "limited");
  assert.equal(feed.providers.tavily.status, "success");
  assert.equal(feed.providers.tavily.completedSearches, 4);
  assert.equal(feed.providers.serpapi.status, "failed");
  assert.equal(feed.providers.serpapi.completedSearches, 2);
  assert.deepEqual(warn.mock.calls.map(c => c.arguments), [["Incomplete Reddit search", "serpapi", "community:timeout"]]);
  assert.doesNotMatch(JSON.stringify([outcome, feed, await stored(redditPath)]), /private-serpapi|api_key|serpapi\.com|community:timeout/);
  assert.equal((await runReddit()).status, "already-attempted");
  assert.deepEqual([mock.tavilyStarts.length, mock.googleRanges.length, mock.calls], [4, 3, 9]);

  mock.timeoutCommunity = false;
  t.mock.timers.tick(day / 2);
  await runReddit();
  const recovered = await readReddit();
  assert.equal(recovered.searchCoverage, "normal");
  assert.equal(recovered.providers.serpapi.completedSearches, 3);
  assert.deepEqual([mock.tavilyStarts.length, mock.googleRanges.length, mock.calls], [8, 6, 18]);
  assert.equal(warn.mock.callCount(), 1);
});

test("SerpApi failures leave Tavily active and the next Google pass recovers its own outstanding window", async t => {
  const mock = mockRedditProviders();
  await runReddit();
  t.mock.timers.tick(9 * day);
  mock.failGoogle = true;
  mock.tavily = [{ url: reviewed.url, title: reviewed.title, published_date: "2027-01-12" }];
  const outcome = await runReddit();
  const feed = await readReddit();
  assert.equal(feed.status, "active");
  assert.equal(feed.coverageLimited, true);
  assert.equal(feed.searchCoverage, "limited");
  assert.equal(feed.providers.serpapi.status, "failed");
  assert.equal(feed.providers.serpapi.lastCollectedAt, ago(0));
  assert.equal(feed.providers.tavily.lastCollectedAt, feed.lastCollectedAt);
  assert.equal(feed.lastCollectedAt, new Date(Date.now()).toISOString());
  assert.ok(feed.items.some(row => row.id === "reddit:abc"));
  assert.doesNotMatch(JSON.stringify([outcome, feed, await stored(redditPath)]), /private-serpapi|api_key/);

  mock.failGoogle = false;
  mock.tavilyStarts.length = mock.googleRanges.length = 0;
  t.mock.timers.tick(day);
  await runReddit();
  assert.deepEqual(mock.tavilyStarts, Array(4).fill("2027-01-07"));
  assert.deepEqual(mock.googleRanges, Array(3).fill("cdr:1,cd_min:01/04/2027,cd_max:01/14/2027"));
  assert.equal((await readReddit()).providers.serpapi.lastCollectedAt, new Date(Date.now()).toISOString());
});

test("one provider can continue when the other has no free credits or no key", async t => {
  const mock = mockRedditProviders();
  mock.tavilyCredits = 0;
  mock.serpapi = [googlePost("abc")];
  await runReddit();
  const feed = await readReddit();
  assert.equal(feed.status, "active");
  assert.equal(feed.providers.tavily.status, "quota-paused");
  assert.equal(feed.providers.serpapi.status, "success");
  assert.equal(feed.searchCoverage, "limited");
  assert.equal(feed.coverageLimited, true);
  assert.ok(feed.items.some(row => row.id === "reddit:abc"));
  assert.equal(mock.tavilyStarts.length, 0);
  assert.equal(mock.googleRanges.length, 3);

  t.mock.timers.tick(day / 2);
  process.env.TAVILY_API_KEY = "";
  await runReddit();
  assert.equal((await readReddit()).providers.tavily.status, "not-configured");
  assert.equal(mock.googleRanges.length, 6);
  t.mock.timers.tick(day / 2);
  process.env.TAVILY_API_KEY = "private-tavily";
  mock.tavilyCredits = 100;
  mock.serpapiCredits = 0;
  await runReddit();
  const recovered = await readReddit();
  assert.equal(recovered.providers.tavily.status, "success");
  assert.equal(recovered.providers.serpapi.status, "quota-paused");
  assert.equal(mock.tavilyStarts.length, 4);
  assert.equal(mock.googleRanges.length, 6);
});

function retryFailed(slot = Math.floor(Date.now() / (day / 2)) * (day / 2), sign = body => signRedditReview(reviewerKey, body)) {
  const body = JSON.stringify({ action: "retry-failed", slot });
  return reddit.POST(new Request(local, {
    method: "POST", body, headers: { "x-reddit-review": sign(body), "content-length": String(Buffer.byteLength(body)) },
  }));
}

test("manual Reddit retry requires a signed current slot, production, both keys and exactly one failed attempt", async () => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  const failed = { startedAt: ago(0), finishedAt: ago(0), status: "failed" };
  const seed = runs => store.put(redditPath, JSON.stringify({ items: [], runs }));
  await seed([failed]);
  assert.equal((await retryFailed(now, () => "")).status, 401);
  assert.equal((await retryFailed(now, () => signRedditReview(reviewerKey, '{"action":"queue"}'))).status, 401);
  process.env.VERCEL_ENV = "preview";
  assert.equal((await retryFailed()).status, 403);
  process.env.VERCEL_ENV = "production";
  assert.equal((await retryFailed(now - day / 2)).status, 409);
  process.env.SERPAPI_API_KEY = "";
  assert.equal((await retryFailed()).status, 409);
  process.env.SERPAPI_API_KEY = "private-serpapi";
  for (const runs of [
    [{ ...failed, startedAt: ago(1), finishedAt: ago(1) }],
    [{ ...failed, status: "success" }],
    [{ ...failed, status: "quota-paused" }],
    [failed, failed],
  ]) {
    await seed(runs);
    assert.equal((await retryFailed()).status, 409);
  }
  assert.equal(mock.calls, 0);
  assert.ok(store.writes.every(write => !write.options));
});

test("one signed retry returns private overlap counts and preserves the cron claim and deduplicated feed", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  const failed = { startedAt: ago(0), finishedAt: ago(0), status: "failed" };
  await store.put(redditPath, JSON.stringify({ items: [], runs: [failed] }));
  t.mock.timers.tick(60_000);
  mock.tavily = [{ url: reviewed.url, title: reviewed.title, published_date: ago(day), content: "private excerpt" }];
  mock.serpapi = [googlePost("ABC"), googlePost("def")];
  assert.equal((await runReddit()).status, "already-attempted");
  const response = await retryFailed();
  assert.equal(response.status, 200);
  const receipt = await response.json();
  assert.equal(receipt.status, "success");
  assert.equal(receipt.completedSearches, 7);
  assert.equal(receipt.overlap, 1);
  assert.equal(receipt.found, 2);
  assert.equal(receipt.added, 2);
  for (const [name, searches, ids] of [["tavily", 4, ["reddit:abc"]], ["serpapi", 3, ["reddit:abc", "reddit:def"]]]) {
    const report = receipt.providers[name];
    assert.equal(report.status, "success");
    assert.equal(report.completedSearches, searches);
    assert.equal(report.returned, searches * ids.length);
    assert.equal(report.dated, searches * ids.length);
    assert.equal(report.found, ids.length);
    assert.deepEqual(report.ids.slice().sort(), ids);
  }
  const feed = await readReddit();
  assert.deepEqual(feed.items.map(item => item.id).sort(), ["reddit:abc", "reddit:def"]);
  assert.doesNotMatch(JSON.stringify(feed.providers), /"ids"/);
  assert.doesNotMatch(JSON.stringify([receipt, feed, await stored(redditPath)]), /private-|private@|private excerpt|api_key/);
  assert.equal((await retryFailed()).status, 409);
  assert.equal((await runReddit()).status, "already-attempted");
  assert.equal(mock.calls, 2 + 4 + 3);
});

test("a running Reddit slot cannot be retried until its execution deadline has passed", async t => {
  process.env.NERVOS_LENS_ADMIN_KEY = reviewerKey;
  const mock = mockRedditProviders();
  await store.put(redditPath, JSON.stringify({ items: [], runs: [{ startedAt: ago(0), status: "running" }] }));
  t.mock.timers.tick(45_000);
  assert.equal((await retryFailed()).status, 409);
  assert.equal(mock.calls, 0);
  t.mock.timers.tick(1);
  assert.equal((await retryFailed()).status, 200);
  assert.equal((await retryFailed()).status, 409);
  assert.equal(mock.calls, 2 + 4 + 3);
});
