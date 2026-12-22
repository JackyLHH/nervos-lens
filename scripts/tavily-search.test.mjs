import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    return next(name === "./discussion-window" ? name + ".ts" : name, context);
  },
});
const { mergeRedditSearches, readTavilySearchBudget, redditCandidateLimit, searchRedditTopics } = await import("../lib/reddit-collection.ts");
hooks.deregister();

const now = Date.parse("2026-12-21T12:00:00Z");
const url = (id, sub = "NervosNetwork") => "https://www.reddit.com/r/" + sub + "/comments/" + id + "/";
const post = (id, date, title = "Community vote", sub) => ({ url: url(id, sub), title, published_date: date });

function mockSearch(t, batches) {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    assert.equal(endpoint, "https://api.tavily.com/search");
    const batch = batches[requests.length] ?? [];
    requests.push(JSON.parse(init.body));
    return Response.json({ results: batch });
  });
  return requests;
}

test("four basic Reddit queries keep undated hits and request publication dates", async t => {
  const requests = mockSearch(t, [[post("abc", "2026-12-14")]]);
  const result = await searchRedditTopics("mock", now, 7, 100);
  assert.equal(result.completedSearches, 4);
  assert.equal(result.exhausted, false);
  assert.equal(requests.length, 4);
  assert.match(requests[0].query, /^site:reddit\.com\/r\/NervosNetwork\/comments\/?\s+r\/NervosNetwork\b/);
  assert.match(requests[3].query, /"Fiber Network"/);
  assert.equal(requests[3].exact_match, true);
  for (const request of requests) {
    assert.equal(request.search_depth, "basic");
    assert.equal(request.auto_parameters, false);
    assert.equal(request.start_date, "2026-12-14");
    assert.equal(request.include_domains_mode, "restrict");
    assert.ok(request.include_domains.every(domain => /^(?:\w+\.)?reddit\.com$/.test(domain)));
    assert.equal(request.include_published_date, true);
    assert.equal(request.filter_by_published_date, false);
  }
  assert.equal(result.items[0].publishedAt, "2026-12-14T00:00:00.000Z");
  assert.equal(result.items[0].publishedAtEstimated, true);
  assert.equal(result.items[0].publishedAtPrecision, "day");
});

test("a rejected scope is identifiable without disclosing any request details or dropping other results", async t => {
  t.mock.method(globalThis, "fetch", async (endpoint, init) => {
    if (JSON.parse(init.body).query.startsWith("site:")) return Response.json({ error: "sensitive" }, { status: 400 });
    return Response.json({ results: [post("abc", "2026-12-18", "Nervos Network development")] });
  });
  const result = await searchRedditTopics("mock", now, 7, 4);
  assert.deepEqual(result.failures, ["community:http-400"]);
  assert.equal(result.completedSearches, 3);
  assert.equal(result.failed, true);
  assert.deepEqual(result.items.map(item => item.id), ["reddit:abc"]);
});

test("undated URLs are separate from published items, deduplicated across scopes and stripped of tracking", async t => {
  const duplicate = { ...post("id1", null), url: "https://old.reddit.com/r/nervosnetwork/comments/ID1/title/?utm_source=app" };
  mockSearch(t, [[
    duplicate, post("id2", "2026-12-32"), post("id3"), post("id4", "2026-12-13T23:59:59Z"),
    post("id5", null), post("id6", null), post("id6", "2026-12-21T12:00:01Z"),
    post("id4"), post("id7", null, "Unrelated", "elsewhere"),
    { ...post("bad"), url: "https://example.org/r/NervosNetwork/comments/bad/" },
    { ...post("bad"), url: url("bad") + "title/comment/" },
  ], [
    post("id1", undefined, "Nervos Network"), post("id3", "2026-12-16T01:30:00+08:00", "Nervos Network"),
    post("id5", "2026-12-21T12:00:00Z", "Nervos Network"),
  ], [post("id3", null, "CKB blockchain")]]);
  const result = await searchRedditTopics("mock", now, 7, 4);
  assert.equal(result.returned, 15);
  assert.equal(result.dated, 2);
  assert.deepEqual(result.candidateUrls, [url("id1"), url("id2")]);
  assert.deepEqual(result.items.map(row => row.id), ["reddit:id5", "reddit:id3"]);
  assert.equal(result.items[1].publishedAt, "2026-12-15T00:00:00.000Z");
});

test("Fiber discovery requires the phrase and ecosystem context even for undated candidates", async t => {
  const hit = (id, title, date) => post(id, date, title, "cryptocurrency");
  mockSearch(t, [[], [], [], [
    hit("a", "Fiber Network for CKB", "2026-12-19"),
    hit("b", "Fiber Network for Nervos Network"),
    hit("c", "Fiber Network broadband", "2026-12-20"),
    hit("d", "Fiber broadband network for CKB"),
    hit("e", "Fiber Network internet speeds"),
  ]]);
  const result = await searchRedditTopics("mock", now, 7, 4);
  assert.deepEqual(result.items.map(row => row.id), ["reddit:a"]);
  assert.deepEqual(result.candidateUrls, [url("b", "cryptocurrency")]);
});

test("candidate links are bounded and discoveries never exceed the available credit count", async t => {
  const requests = mockSearch(t, [
    Array.from({ length: 20 }, (_, i) => post("a" + i)),
    [post("b", null, "Nervos Network")],
  ]);
  const paused = await searchRedditTopics("mock", now, 7, 0);
  assert.equal(paused.exhausted, true);
  assert.equal(requests.length, 0);
  const result = await searchRedditTopics("mock", now, 7, 2);
  assert.equal(requests.length, 2);
  assert.equal(result.exhausted, true);
  assert.equal(result.items.length, 0);
  const pending = mergeRedditSearches([], [result], [url("a0")]);
  assert.equal(pending.candidateUrls.length, redditCandidateLimit);
  assert.equal(pending.counts.truncated, 1);
  assert.ok(pending.candidateUrls.includes(url("b")));
  assert.equal(redditCandidateLimit, 20);
});

test("a paid account or enabled pay-as-you-go cannot authorize a search", async t => {
  const account = { current_plan: "Researcher", plan_usage: 100, plan_limit: 1000, paygo_limit: 1 };
  t.mock.method(globalThis, "fetch", async endpoint => {
    assert.equal(endpoint, "https://api.tavily.com/usage");
    return Response.json({ account, key: { usage: 8, limit: 10 } });
  });
  await assert.rejects(readTavilySearchBudget("mock"), /free plan/);
  account.paygo_limit = 0;
  account.current_plan = "Paid";
  await assert.rejects(readTavilySearchBudget("mock"), /free plan/);
  account.current_plan = "Researcher";
  assert.equal(await readTavilySearchBudget("mock"), 2);
});
