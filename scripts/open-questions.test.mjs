import assert from "node:assert/strict";
import test from "node:test";
import { checkQuestions, questionContext } from "./open-questions.mjs";
import { telegramRef } from "../lib/discussion-notes.ts";

const day = "2026-12-18";
const url = "https://talk.nervos.org/t/42";
const question = { id: "restore", question: "Can a node be restored?", status: "open", sources: [url] };
const draft = (...followUps) => ({
  windowStart: day + "T00:00:00.000Z", highlights: [{ urls: [url] }], discussionNotes: { topics: [], followUps },
});
const dated = (date, status) => ({ ...draft({ ...question, status }), windowStart: date + "T00:00:00.000Z" });

test("daily editor sees earlier IDs beyond seven days, never this or a future edition", () => {
  const context = questionContext(day, { issues: [
    dated("2026-12-19", "resolved"), dated(day, "responded"), dated("2026-12-03", "open"),
    dated("2026-12-02", "open"), { ...draft({ ...question, id: "expired" }), windowStart: "2026-09-09T00:00:00.000Z" },
  ] }, [{ date: "2026-12-17", paragraphs: ["Older"] }]);
  assert.deepEqual(context.previous, [{ id: "restore", date: "2026-12-03", status: "open", question: question.question }]);
  assert.deepEqual(context.telegram, []);
  assert.deepEqual(checkQuestions(context, draft({ ...question, status: "responded" })), { topics: 0, updates: 1 });
  assert.throws(() => checkQuestions(context, draft({ ...question, id: "changed" })), /Reuse/);
});

test("no quota, no untracked resolutions, no Telegram substitution", () => {
  const context = questionContext(day, { issues: [] }, [{ date: day, paragraphs: ["Published"] }]);
  assert.equal(checkQuestions(context, draft()).updates, 0);
  assert.throws(() => checkQuestions(context, draft({ ...question, status: "resolved" })), /start open/);
  assert.throws(() => checkQuestions(context, draft(question, { ...question, id: "other" })), /Reuse/);
  assert.throws(() => checkQuestions(context, draft({ ...question, sources: [telegramRef("Other")] })), /cited/);
  assert.equal(checkQuestions(context, draft({ ...question, sources: [telegramRef("Published")] })).updates, 1);
});

test("an ongoing event can have a milestone without implying an answer or resolution", () => {
  const event = { ...question, question: "Wallet beta testing begins next week." };
  const earlier = { ...draft(event), windowStart: "2026-12-17T00:00:00.000Z" };
  const context = questionContext(day, { issues: [earlier] }, []);
  assert.equal(checkQuestions(context, draft({ ...event, status: "updated", question: "Wallet testing has begun." })).updates, 1);
  assert.throws(() => checkQuestions(context, draft({ ...event, id: "other", status: "updated" })), /start open/);
});

test("project feedback requires a known project, explicit stance and a public article link", () => {
  const context = questionContext(day, { issues: [] }, [{ date: day, paragraphs: ["Public"] }]);
  const issue = draft();
  const feedback = { project: context.projectNames[0], stance: "negative", sources: [url] };
  issue.highlights[0].detail = "One user reported a problem with " + feedback.project + ".";
  issue.discussionNotes.projectFeedback = [feedback];
  assert.equal(checkQuestions(context, issue).updates, 0);
  for (const change of [{ project: "made-up-project" }, { project: context.projectNames[1] }, { sources: [telegramRef("Public")] },
    { stance: "unknown" }, { sources: [] }, { raw: "private" }]) {
    issue.discussionNotes.projectFeedback = [{ ...feedback, ...change }];
    assert.throws(() => checkQuestions(context, issue));
  }
});
