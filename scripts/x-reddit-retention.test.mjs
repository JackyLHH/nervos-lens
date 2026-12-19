import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// Exercise both production handlers with an in-memory store and no network.
const blob = `
  export class BlobPreconditionFailedError extends Error {}
  const objects = new Map();
  export function get(key) {
    const raw = objects.get(key);
    return raw && { statusCode: 200, stream: new Response(raw).body, blob: { size: Buffer.byteLength(raw), etag: key } };
  }
  export function head(key) { return { etag: key }; }
  export function put(key, raw) { objects.set(key, raw); return head(key); }
  export function reset() { objects.clear(); }
`;
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "@vercel/blob") return { url: "data:text/javascript," + encodeURIComponent(blob), shortCircuit: true };
    return next(name.startsWith(".") && !name.endsWith(".ts") ? name + ".ts" : name, context);
  },
});
const store = await import("@vercel/blob");
const x = await import("../app/api/grok-x/published/route.ts");
const reddit = await import("../app/api/reddit/route.ts");
hooks.deregister();

const now = Date.parse("2027-01-04T12:00:00Z");
const day = 86_400_000;
const cutoff = 100 * day;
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

test.beforeEach(t => {
  store.reset();
  t.mock.timers.enable({ apis: ["Date"], now });
  t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected external request"); });
  const env = {
    CRON_SECRET: "local-test", BLOB_STORE_ID: "local-test", VERCEL_ENV: "production",
    NERVOS_X_EXPORT_SECRET: "local-test", TAVILY_API_KEY: "",
  };
  const saved = process.env;
  process.env = { ...saved, ...env };
  t.after(() => { process.env = saved; });
});

test("X import, public read and scheduled cleanup use 100 days while cards use 1, 7 and 30", async t => {
  const ages = [day, 7 * day, 30 * day, 31 * day, 99 * day, cutoff, cutoff + 1];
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
  const large = Array.from({ length: 6000 }, (_, i) => xPost(i + 1, (1 + i % 95) * day));
  assert.equal((await publish(snapshot(large))).status, 200);
  assert.equal((await publish(snapshot([...large, xPost(6001, day)]))).status, 400);
  t.mock.timers.tick(1);
  assert.equal((await publish(snapshot([large[0]], ago(-1)))).status, 200);
  assert.equal((await stored(xPath)).items.length, 1);
});

test("truncation outside the 30-day window does not freeze card counts", async () => {
  const countsAtCapture = { last24Hours: 3, last7Days: 8, last30Days: 10 };
  const source = { ...snapshot([xPost(1, day)]), hasMore: true, collection: { lastCollectedAt: ago(0), countsAtCapture } };
  await store.put(xPath, JSON.stringify(source));
  assert.deepEqual((await (await x.GET(new Request(local))).json()).counts, countsAtCapture);
  source.items.push(xPost(2, 31 * day));
  await store.put(xPath, JSON.stringify(source));
  const current = await (await x.GET(new Request(local))).json();
  assert.equal(current.hasMore, true);
  assert.equal(current.countsAsOf, null);
  assert.deepEqual(current.counts, { last24Hours: 1, last7Days: 1, last30Days: 1 });
});

test("Reddit backfill and legacy snapshots expire on the same rolling boundary, even while paused", async t => {
  const { items } = await (await reddit.GET(new Request(local))).json();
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
  assert.equal((await stored(redditPath)).items.length, 0);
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
    return Response.json({ results: [99, 100].map(age => ({
      url: "https://www.reddit.com/r/NervosNetwork/comments/ab" + age + "/",
      title: "Nervos Network Fiber Network blockchain", published_date: ago(age * day),
    })) });
  });
  const result = await reddit.GET(new Request(local, { headers: cron }));
  assert.equal((await result.json()).status, "success");
  assert.deepEqual(searches, Array(4).fill(ago(cutoff).slice(0, 10)));
  assert.deepEqual((await stored(redditPath)).items.map(row => row.id), ["reddit:ab99"]);
});
