// Give the daily editor a compact index of earlier questions, even when
// their last update has aged out of the seven-day panel. No raw chat input.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { telegramDailySummaries } from "../data/telegram-daily-summaries.ts";
import { discussionSummaryArchiveDays } from "../lib/discussion-summary-categories.ts";
import { isDiscussionNotes, telegramRef } from "../lib/discussion-notes.ts";
import { namedProjects, projectNames } from "../lib/project-spotlight.ts";

export function questionContext(day, archive, telegram = telegramDailySummaries) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day))
    || new Date(day).toISOString().slice(0, 10) !== day || !Array.isArray(archive?.issues)) {
    throw Error("Expected a UTC reporting day and a validated archive.");
  }
  const earliest = new Date(Date.parse(day) - (discussionSummaryArchiveDays - 1) * 86400000).toISOString().slice(0, 10);
  const tracked = new Map();
  for (const issue of archive.issues) {
    const date = issue.windowStart.slice(0, 10);
    if (date < earliest || date >= day) continue;
    for (const { id, question, status } of issue.discussionNotes?.followUps ?? []) {
      if (!tracked.has(id)) tracked.set(id, { id, question, status, date });
    }
  }
  const paragraphs = telegram.find(item => item.date === day)?.paragraphs ?? [];
  return { day, previous: [...tracked.values()], projectNames, telegram: paragraphs.map(text => ({ ref: telegramRef(text), text })) };
}

export function checkQuestions(context, issue) {
  if (issue.windowStart !== context.day + "T00:00:00.000Z") throw Error("Wrong reporting day.");
  const notes = issue.discussionNotes;
  if (notes === undefined) return { topics: 0, updates: 0 };
  const urls = new Set(issue.highlights.flatMap(h => h.urls));
  if (!isDiscussionNotes(notes, urls, new Set(context.telegram.map(p => p.ref)))) {
    throw Error("Use only cited posts or public Telegram paragraphs from the reporting date.");
  }
  for (const entry of notes.projectFeedback ?? []) {
    if (!projectNames.includes(entry.project) || !entry.sources.every(url => issue.highlights.some(
      story => story.urls.includes(url) && namedProjects(story.detail).has(entry.project)))) {
      throw Error("Each feedback reference must match a published story naming that project.");
    }
  }
  const seen = new Set();
  for (const item of notes.followUps) {
    const normalized = item.question.toLowerCase().replace(/\s+/g, " ");
    const prior = context.previous.find(p => p.id === item.id);
    if (!prior && item.status !== "open") throw Error("A new watch item must start open.");
    if (seen.has(normalized) || context.previous.some(p =>
      p.id !== item.id && p.question.toLowerCase().replace(/\s+/g, " ") === normalized)) {
      throw Error("Reuse the existing watch ID and record one update per issue.");
    }
    seen.add(normalized);
  }
  return { topics: notes.topics.length, updates: notes.followUps.length };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [day, base, ready] = process.argv.slice(2);
    if (!base || process.argv.length > 5) throw Error("Usage: node scripts/open-questions.mjs YYYY-MM-DD base.json [ready.json]");
    const json = async file => JSON.parse(await readFile(file, "utf8"));
    const context = questionContext(day, await json(base));
    console.log(JSON.stringify(ready ? checkQuestions(context, await json(ready)) : context, null, 2));
  } catch (error) {
    console.error(error.constructor === Error && !error.code ? error.message : "Check the question review inputs.");
    process.exitCode = 1;
  }
}
