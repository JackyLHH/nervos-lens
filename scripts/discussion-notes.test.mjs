import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discussionContext, isDiscussionNotes, questionDates, questionHistory, telegramRef } from "../lib/discussion-notes.ts";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";

const x = "https://x.com/example/status/1";
const talk = "https://talk.nervos.org/t/321/2";
const cited = new Set([x, talk]);
const paragraph = "Anonymous summary";
const ref = telegramRef(paragraph);
const topic = { name: "Fiber payments", sources: [x, talk, ref], comparison: "Posts shared demos. Testers discussed retries." };
const followUp = { id: "payment-status", status: "open", question: "Was the retry tested?", sources: [talk] };
const notes = { topics: [topic], followUps: [followUp] };
const issue = (day, status = "open") => ({
  windowStart: day + "T00:00:00.000Z",
  highlights: [{ detail: "Public update " + day, urls: [x, talk] }],
  discussionNotes: { topics: [topic], followUps: [{ ...followUp, status }] },
});

test("only references to published highlights and same-day anonymous paragraphs are accepted", () => {
  const valid = n => isDiscussionNotes(n, cited, new Set([ref]));
  assert.equal(telegramRef("跨平台 Fiber"), "telegram:99a6d59eb0dbee93");
  assert.ok(valid(notes));
  assert.ok(isDiscussionNotes(notes, cited));
  assert.ok(!isDiscussionNotes(notes, cited, new Set()));
  assert.ok(!isDiscussionNotes(notes, cited, new Set([telegramRef("Another day")])));
  for (const bad of ["https://x.com/example/status/2", "https://t.me/sample/1", "telegram:0", "telegram:1", "telegram:012", 1]) {
    const invalid = { ...notes, topics: [{ ...topic, sources: [x, bad] }] };
    assert.ok(!valid(invalid));
    assert.ok(!isDiscussionNotes(invalid, cited));
  }
  assert.ok(!valid({ ...notes, topics: [topic, { ...topic, name: "FIBER PAYMENTS" }] }));
  assert.ok(!valid({ ...notes, topics: [{ ...topic, comparison: "@someone" }] }));
  assert.ok(!valid({ ...notes, topics: [{ ...topic, sources: [talk] }] }));
  assert.ok(!valid({ ...notes, followUps: [followUp, followUp] }));
  for (const patch of [{ status: "fixed" }, { question: "@someone" }, { message: "private" }, { id: "" },
    { id: "user-1234567890" }, { sources: [] }, { sources: [x, x] }]) {
    assert.ok(!valid({ ...notes, followUps: [{ ...followUp, ...patch }] }));
  }
});

test("topic windows use UTC reporting dates, combine shared citations once and never substitute newer Telegram text", () => {
  const days = ["2026-12-18", "2026-12-17", "2026-12-11", "2026-12-10"];
  const archive = days.map(day => issue(day));
  const telegram = [{ date: days[0], paragraphs: ["Future"] }, { date: days[1], paragraphs: [paragraph] }];
  const { forTopic } = discussionContext(archive, telegram, days[1]);
  const today = forTopic("FIBER PAYMENTS", days[1]);
  assert.deepEqual(today, [{ date: days[1], comparison: topic.comparison, stories: [
    { detail: "Public update 2026-12-17", urls: [x, talk] }, { detail: "Anonymous summary", urls: [] },
  ] }]);
  assert.deepEqual(forTopic(topic.name, days[2]).map(s => s.date), [days[1], days[2]]);
  assert.deepEqual(forTopic("Fiber", days[2]), []);
});

test("reordering Telegram paragraphs preserves links and corrections remove only unsupported material", () => {
  const date = "2026-12-17";
  const input = issue(date);
  input.discussionNotes.followUps.push({ ...followUp, id: "telegram-only", sources: [ref] });
  const context = paragraphs => discussionContext([input], [
    { date: "2026-12-16", paragraphs: [paragraph] }, { date, paragraphs },
  ], date);
  const before = context([paragraph, "Another subject"]);
  const moved = context(["Another subject", paragraph]);
  assert.deepEqual(moved.threads, before.threads);
  assert.deepEqual(moved.forTopic(topic.name, date), before.forTopic(topic.name, date));
  assert.equal(moved.threads[1].updates[0].stories[0].detail, paragraph);
  for (const corrected of [context(["Another subject", "Edited"]), context([])]) {
    assert.deepEqual(corrected.threads.map(thread => thread.id), [followUp.id]);
    const [day] = corrected.forTopic(topic.name, date);
    assert.equal(day.comparison, undefined);
    assert.deepEqual(day.stories, input.highlights);
  }
});

test("a source shared by several stories preserves each story once for topics and questions", () => {
  const date = "2026-12-17";
  const input = issue(date);
  input.highlights.push({ detail: "A separate development", urls: [talk] });
  const context = discussionContext([input], [], date);
  assert.deepEqual(context.forTopic(topic.name, date)[0].stories, input.highlights);
  assert.deepEqual(context.threads[0].updates[0].stories, input.highlights);
});

test("stale Telegram references do not block retention or a new issue, but drafts need current evidence", t => {
  const dir = mkdtempSync(join(tmpdir(), "notes-validation-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const day = 86_400_000;
  const date = n => new Date((Math.floor(Date.now() / day) - n) * day).toISOString();
  const empty = n => ({
    windowStart: date(n), windowEnd: date(n - 1), generatedAt: date(n - 1),
    sources: ["x", "nervos-talk"], highlights: [], featuredDiscussions: [],
  });
  const oldNotes = { topics: [], followUps: [{ ...followUp, sources: [ref] }] };
  const base = { issues: [{ ...empty(2), discussionNotes: oldNotes }] };
  const current = { ...empty(1), developerActivity: { asOf: date(0), day: { projects: [], people: [] }, news: [] } };
  const evidence = {
    window: { startInclusive: current.windowStart, endExclusive: current.windowEnd },
    sources: current.sources.map(source => ({ source, evidence: [] })),
  };
  function run(mode, ...inputs) {
    const paths = inputs.map((input, i) => {
      const path = join(dir, i + ".json");
      writeFileSync(path, JSON.stringify(input));
      return path;
    });
    return spawnSync(process.execPath, [join(import.meta.dirname, "validate-discussion-summary.mjs"), mode, ...paths], { encoding: "utf8" });
  }
  const pruned = run("--prune", base);
  assert.equal(pruned.status, 0, pruned.stderr);
  assert.deepEqual(JSON.parse(pruned.stdout), base);
  const appended = run("--append", base, current, evidence);
  assert.equal(appended.status, 0, appended.stderr);
  const next = JSON.parse(appended.stdout);
  assert.deepEqual(next.issues, [current, ...base.issues]);
  assert.equal(run("--compare-base", base, next).status, 0);
  const bad = { ...current, discussionNotes: oldNotes };
  for (const failure of [run("--append", base, bad, evidence),
    run("--compare-base", base, { issues: [bad, ...base.issues] }),
    run("--compare-base", next, { issues: [bad, ...base.issues] })]) {
    assert.equal(failure.status, 1);
    assert.match(failure.stderr, /discussion notes/);
  }
});

test("stable IDs attach the earlier history to recent updates without leaking later resolutions into archives", () => {
  const archive = [issue("2026-12-18", "resolved"), issue("2026-12-17", "responded"), issue("2026-12-01")];
  const history = end => discussionContext(archive, [], end).threads.map(t => t.updates.map(u => u.status));
  assert.deepEqual(history("2026-12-18"), [["resolved", "responded", "open"]]);
  assert.deepEqual(history("2026-12-17"), [["responded", "open"]]);
  assert.deepEqual(history("2026-12-01"), [["open"]]);
  assert.deepEqual(history("2026-12-25"), []);
  const legacy = { ...archive[0], discussionNotes: undefined };
  assert.deepEqual(discussionContext([legacy], [], "2026-12-18").threads, []);
});

test("the newspaper can fit any number of distinct subjects from the reporting date and preceding six days", () => {
  const row = (date, ...ids) => {
    const data = issue(date);
    data.discussionNotes.followUps = ids.map(id => ({ ...followUp, id, question: id + " " + date }));
    return data;
  };
  const archive = [
    row("2026-12-21", "next"), row("2026-12-20", "a", "b", "c"), row("2026-12-19", "a"),
    row("2026-12-18", "a", "prior"), row("2026-12-12", "older"), row("2026-12-11", "expired"),
  ];
  const headlines = day => discussionContext(archive, [], day).threads.map(t => t.question);
  assert.deepEqual(headlines("2026-12-20"), ["a 2026-12-20", "b 2026-12-20", "c 2026-12-20", "prior 2026-12-18"]);
  assert.deepEqual(headlines("2026-12-19"), ["a 2026-12-19", "prior 2026-12-18"]);
  assert.deepEqual(headlines("2026-12-17"), ["older 2026-12-12", "expired 2026-12-11"]);
  assert.deepEqual(headlines("2026-12-28"), []);
  assert.equal(questionHistory(archive, [], "2026-12-20", 60).length, 6);
});

test("the tracker retains quiet questions for 60 UTC days, without treating silence as a resolution", () => {
  const end = "2026-12-18";
  function older(days, id) {
    const date = new Date(Date.parse(end) - days * 86400000).toISOString().slice(0, 10);
    const row = issue(date);
    row.discussionNotes.followUps[0].id = id;
    return row;
  }
  const archive = [0, 1, 2, 3, 4, 5, 6, 7, 59, 60].map(n => older(n, "question-" + n));
  assert.deepEqual(discussionContext(archive, [], end).threads.map(item => item.id),
    archive.slice(0, 7).map(item => item.discussionNotes.followUps[0].id));
  const history = questionHistory(archive, [], end, discussionSummaryArchiveDays);
  assert.deepEqual(history.map(t => t.daysSinceUpdate), [0, 1, 2, 3, 4, 5, 6, 7, 59]);
  assert.ok(history.every(t => t.status === "open"));
  assert.equal(history.at(-1).thread.id, "question-59");
});

test("first response and resolution use recorded dates, even after another response or reopening", () => {
  const archive = [issue("2026-12-20"), issue("2026-12-18", "resolved"), issue("2026-12-17", "responded"),
    issue("2026-12-16", "responded"), issue("2026-11-28")];
  const lookup = date => questionHistory(archive, [], date, discussionSummaryArchiveDays)[0];
  const current = lookup("2026-12-20");
  assert.equal(current.status, "open");
  assert.deepEqual(questionDates(current.thread), {
    first: "2026-11-28", response: "2026-12-16", resolution: "2026-12-18",
  });
  assert.equal(lookup("2026-12-19").status, "resolved");
  assert.equal(lookup("2026-12-17").status, "responded");
  assert.equal(questionDates(lookup("2026-12-17").thread).resolution, undefined);
  const [direct] = questionHistory([archive[1], archive[4]], [], "2026-12-18", discussionSummaryArchiveDays);
  assert.equal(questionDates(direct.thread).response, undefined);
});

test("a withdrawn Telegram paragraph cannot supply evidence of a resolution", () => {
  const end = "2026-12-18";
  const confirmation = issue(end, "resolved");
  confirmation.discussionNotes.followUps[0].sources = [ref];
  const history = telegram => questionHistory([confirmation, issue("2026-12-01")], telegram, end, discussionSummaryArchiveDays);
  assert.equal(history([{ date: end, paragraphs: [paragraph] }])[0].status, "resolved");
  const [previous] = history([{ date: end, paragraphs: ["Corrected text"] }]);
  assert.equal(previous.status, "open");
  assert.equal(previous.daysSinceUpdate, 17);
});

test("a watch item can report progress without being a question, reply or resolution", () => {
  const day = "2026-12-18";
  const current = issue(day, "updated");
  const previous = issue("2026-12-12");
  const label = "Fiber Studio ships its first Android testnet build.";
  current.discussionNotes.followUps[0].question = label;
  previous.discussionNotes.followUps[0].question = "Fiber Studio is testing a mobile wallet.";
  assert.ok(isDiscussionNotes(current.discussionNotes, cited, new Set([ref])));
  const history = [current, previous];
  const [latest] = questionHistory(history, [], day, discussionSummaryArchiveDays);
  assert.equal(latest.thread.question, label);
  assert.equal(latest.status, "updated");
  assert.deepEqual(questionDates(latest.thread), { first: "2026-12-12", response: undefined, resolution: undefined });
  assert.equal(discussionContext(history, [], "2026-12-12").threads[0].question, previous.discussionNotes.followUps[0].question);
});
