import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name.startsWith("./") ? name + ".ts" : name, context);
  },
});
const { searchSerpApiReddit } = await import("../lib/reddit-serpapi.ts");
hooks.deregister();

const now = Date.parse("2026-12-22T00:02:00Z");
const run = () => searchSerpApiReddit("test-secret", now, 7);
const post = (id, date, title = "Community vote : r/NervosNetwork", sub = "NervosNetwork") =>
  ({ link: `https://www.reddit.com/r/${sub}/comments/${id}/topic/?utm_source=google`, title, date });
function mock(t, results = []) {
  const plan = {
    account_status: "Active", plan_name: "Free Plan", plan_monthly_price: 0,
    plan_searches_left: 250, total_searches_left: 250, account_rate_limit_per_hour: 50, this_hour_searches: 0,
  };
  const queries = [];
  t.mock.method(globalThis, "fetch", async (endpoint, options) => {
    const url = new URL(endpoint);
    assert.equal(url.origin, "https://serpapi.com");
    assert.equal(url.searchParams.get("api_key"), "test-secret");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    if (url.pathname === "/account") return Response.json(plan);
    assert.equal(url.pathname, "/search.json");
    assert.equal(url.searchParams.get("engine"), "google");
    const batch = results[queries.length] ?? [];
    queries.push(url.searchParams.get("q"));
    if (batch instanceof Response) return batch;
    return Response.json({ search_metadata: { status: "Success" }, organic_results: batch });
  });
  return { plan, queries };
}

test("SerpApi runs only on verified free credits, respects hourly limits and never draws extra credits", async t => {
  const { plan, queries } = mock(t);
  plan.plan_monthly_price = 10;
  await assert.rejects(run(), /free plan/);
  plan.plan_monthly_price = 0;
  plan.plan_searches_left = null;
  await assert.rejects(run(), /allowance/);
  plan.plan_searches_left = 0;
  assert.equal((await run()).exhausted, true);
  assert.deepEqual(queries, []);
  plan.plan_searches_left = 2;
  assert.equal((await run()).completedSearches, 2);
  plan.this_hour_searches = 49;
  assert.equal((await run()).completedSearches, 1);
  assert.equal(queries.length, 3);
});

test("Google uses three scopes, explicit dates only, and keeps undated links private", async t => {
  const { queries } = mock(t, [[
    post("1ynu85m", "Dec 18, 2026"), post("1yq5mjw", "December 21, 2026"),
    post("relative", "3 days ago"), post("partial", "Dec 17"), post("old", "Dec 14, 2026"),
    post("future", "2026-12-23"), post("removed", "Dec 18, 2026", "[removed]"),
    { ...post("abc", "Dec 19, 2026"), link: "https://reddit.com/r/NervosNetwork/comments/abc/title/comment/" },
  ], [
    post("other", "Dec 19, 2026", "CKB unrelated", "other"),
    post("ckb", "2026-12-20", "CKB blockchain", "CryptoCurrency"),
  ], [
    post("broad", "2026-12-20", "Fiber Network broadband", "test"),
    post("fiber", "2026-12-20", "Fiber Network on CKB", "test"),
  ]]);
  const result = await run();
  assert.equal(queries.length, 3);
  assert.equal(queries[0], "site:reddit.com/r/NervosNetwork/comments/");
  assert.match(queries[1], /Nervos.*OR.*CKB/);
  assert.match(queries[2], /"Fiber Network"/);
  assert.deepEqual(result.items.map(row => row.id), ["reddit:1yq5mjw", "reddit:ckb", "reddit:fiber", "reddit:1ynu85m"]);
  assert.equal(result.items[0].publishedAt, "2026-12-21T00:00:00.000Z");
  assert.equal(result.items[0].title, "Community vote");
  assert.deepEqual(result.candidateUrls, ["relative", "partial"].map(id => `https://www.reddit.com/r/NervosNetwork/comments/${id}/`));
});

test("a successful Google no-match counts, while incomplete searches keep other results and report failure", async t => {
  mock(t, [[post("abc", "Dec 21, 2026")],
    Response.json({ search_metadata: { status: "Success" }, error: "Google hasn't returned any results for this query." }),
    Response.json({ search_metadata: { status: "Processing" } }),
  ]);
  const result = await run();
  assert.equal(result.failed, true);
  assert.equal(result.completedSearches, 2);
  assert.equal(result.items.length, 1);
});
