import assert from "node:assert/strict";
import test from "node:test";
import { namedProjects, projectNames, projectSpotlight, projectCoverage } from "../lib/project-spotlight.ts";

const day = "2026-12-18";
const post = (id, title, publishedAt = day) => ({
  id, title, source: "x", publishedAt, url: "https://x.com/ckb/status/" + id,
});

test("canonical names, aliases, punctuation and Chinese text match without substring or URL matches", () => {
  for (const name of projectNames) assert.deepEqual([...namedProjects(name)], [name]);
  assert.deepEqual([...namedProjects("讨论KeyMe和Quota Cell，#QuotaCell @PocketNodeCKB，暖暖猫舍。")],
    ["KeyMe", "QuotaCell", "Pocket Node", "CellCat"]);
  assert.deepEqual([...namedProjects("CKAutomata’s Ｑｕａｎｔｕｍ‑Ｐｕｒｓｅ test")], ["CKAutomata", "Quantum Purse"]);
  assert.equal(namedProjects("xkeyme x_keyme keymethod éKeyMe https://example.com/QuotaCell?e=1 Fiber DAO").size, 0);
});

test("a duplicate post or cross-post counts once with platform links, and replies use their own UTC day", () => {
  const topic = {
    source: "nervos-talk", title: "QuotaCell", url: "https://talk.nervos.org/t/5", publishedAt: "2026-08-01",
    talkReplies: [
      { publishedAt: day, url: "https://talk.nervos.org/t/5/11", summary: "QuotaCell update" },
      { publishedAt: day, url: "https://talk.nervos.org/t/5/12", summary: "Thanks!" },
      { publishedAt: day, url: "https://talk.nervos.org/t/5/13", summary: null },
      { publishedAt: "2026-12-19T04:45:04+08:00", url: "https://talk.nervos.org/t/5/14", summary: "QuotaCell vote" },
    ],
  };
  const input = [
    post(1, "QuotaCell UPDATE"), { ...post(1, "QuotaCell"), url: "https://twitter.com/other/status/1?s=20" },
    post(2, "QuotaCell vote", "2026-12-19T00:00:00Z"), post(3, "QuotaCell vote", "2026-12-11"),
    post(4, "QuotaCell update", "2026-12-05"), post(5, "QuotaCell vote", "2026-12-04"),
    post(6, "QuotaCell news", "2026-12-12"), topic, topic,
  ];
  const week = projectSpotlight(input, [], day, 7);
  assert.equal(week.firstDay, "2026-12-12");
  assert.deepEqual(week.rows[0].daily, [1, 0, 0, 0, 0, 0, 2]);
  assert.equal(week.rows[0].previous, 2);
  assert.deepEqual(week.rows[0].platforms, ["nervos-talk", "x"]);
  assert.equal(week.rows[0].current[0].urls.length, 2);
  const month = projectSpotlight(input, [], day, 30);
  assert.equal(month.rows[0].current.length, 6);
  assert.equal(month.rows[0].previous, null);
});

test("only matching anonymous Telegram summary paragraphs are shown, limited to one observation per day", () => {
  const input = [
    { ...post(1, "PayMOD"), source: "telegram", url: "https://t.me/group/1" },
    { ...post(2, "PayMOD"), url: "javascript:alert(1)" },
    { ...post(3, "PayMOD"), url: "https://x.com.attacker.com/user/status/3" },
    { ...post(4, "PayMOD"), url: "https://me:x@x.com/user/status/4" },
  ];
  const telegram = [{ date: day, paragraphs: ["QuotaCell passed.", "Unrelated.", "QuotaCell advanced."] }];
  const { rows, firstDay } = projectSpotlight(input, telegram, day, 7);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].current.length, 1);
  assert.deepEqual(projectCoverage(rows[0], [], firstDay, day), [
    { date: day, stories: [{ detail: "QuotaCell passed. QuotaCell advanced.", urls: [] }] },
  ]);
});

test("the directory and project detail cover the same 60 UTC days, including day 60", () => {
  const input = [post(1, "PagePay old", "2026-10-19"), post(2, "PagePay start", "2026-10-20"),
    post(3, "PagePay latest"), post(4, "PagePay next", "2026-12-19")];
  const { rows, firstDay } = projectSpotlight(input, [], day, 60);
  assert.equal(firstDay, "2026-10-20");
  assert.equal(rows[0].daily.length, 60);
  assert.equal(rows[0].current.length, 2);
  assert.deepEqual(projectCoverage(rows[0], [], firstDay, day).map(item => item.date), [day, firstDay]);
});

test("feedback requires a project named by the cited article and an explicit same-day review", () => {
  const input = [post(1, "A QuotaCell report")];
  const { rows, firstDay } = projectSpotlight(input, [], day, 7);
  const url = input[0].url;
  const highlights = [{ detail: "QuotaCell is under review.", urls: [url] }];
  const base = { highlights, windowStart: day };
  const feedback = { project: "QuotaCell", stance: "negative", sources: [url] };
  const checked = (entry) => ({ ...base, discussionNotes: { projectFeedback: [entry] } });
  const detail = (issue) => projectCoverage(rows[0], [issue], firstDay, day)[0].stories;
  assert.deepEqual(detail(checked(feedback)), [{ detail: "Criticism · QuotaCell is under review.", urls: [url] }]);
  assert.match(detail(checked({ ...feedback, stance: "positive" }))[0].detail, /^Support/);
  assert.deepEqual(detail(checked({ ...feedback, project: "KeyMe" })), detail(base));
  assert.deepEqual(detail(checked({ ...feedback, sources: ["https://x.com/u/status/8"] })), detail(base));
  assert.deepEqual(detail({ ...checked(feedback), windowStart: "2026-12-19" }), [{ detail: input[0].title, urls: [url] }]);
});

test("briefing-only projects remain readable after the rankings without double counting or lookahead", () => {
  const issue = (windowStart, detail) => ({
    windowStart, highlights: [{ detail, urls: ["https://talk.nervos.org/t/1/3"] }],
  });
  const issues = [
    issue(day, "KeyMe and Quantum Purse news."),
    issue("2026-12-19", "QuotaCell update."),
    issue("2026-12-09", "CKAutomata update."),
  ];
  const { rows, firstDay } = projectSpotlight([post(5, "Quantum Purse launch")], [], day, 7, issues);
  assert.deepEqual(rows.map(({ name, current }) => [name, current.length]), [["Quantum Purse", 1], ["KeyMe", 0]]);
  assert.deepEqual(projectCoverage(rows[1], issues, firstDay, day)[0].stories[0].urls, ["https://talk.nervos.org/t/1/3"]);
});
