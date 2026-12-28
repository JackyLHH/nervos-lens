import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Exercise the next week across a year boundary without changing any published file.
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "lens-week-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const save = (name, data) => writeFile(join(cwd, name), JSON.stringify(data));
  const date = i => new Date(Date.UTC(2027, 0, 3 + i)).toISOString().slice(0, 10);
  const end = date(0);
  const run = flag => execFileSync(process.execPath, ["scripts/prepare-weekly.mjs", end, flag],
    { cwd, encoding: "utf8", stdio: "pipe" });
  for (const path of ["lib", "scripts", "data/weekly"]) await mkdir(join(cwd, path), { recursive: true });
  for (const path of ["scripts/prepare-weekly.mjs", "lib/community-sentiment.ts", "lib/discussion-summary-categories.ts"]) {
    await copyFile(path, join(cwd, path));
  }
  const days = Array.from({ length: 7 }, (_, i) => i - 6);
  const chats = days.map(i => ({ date: date(i), participantCount: 2, messageCount: 4 }));
  const telegram = (through = end, matchedDays = 7) => writeFile(join(cwd, "data/telegram-daily-summaries.ts"),
    "export const telegramDailySummaries = " + JSON.stringify(chats) + ";\nexport const telegramWindowParticipants = "
      + JSON.stringify({ through, last7Days: { count: 8, matchedDays } }) + ";\n");
  await telegram();
  const window = (i, days) => ({
    start: date(i - days + 1), end: date(i), days, sample: days * 4, sources: ["x"],
    topics: [], mood: days === 1 ? null : { positive: 10, neutral: 85, negative: 5 },
    market: "Mixed", ecosystem: "Neutral", note: "Limited data.",
  });
  const issues = days.map(i => ({
    windowStart: date(i) + "T00:00:00.000Z", windowEnd: date(i + 1) + "T00:00:00.000Z",
    highlights: [], dailyActivity: { x: 4, topics: 1, replies: 0 },
    sentiment: { end: date(i), partial: true, gaps: ["partial"], today: window(i, 1), week: window(i, 7) },
  }));
  await save("data/discussion-summary.json", { issues });
  const stem = "data/weekly/" + end;
  await save(stem + "-pulse.json", {
    issueEnd: end, period: "week", source: "https://pulse.lusocryptolabs.com/digest?p=week&lang=en",
    asOf: date(1) + "T00:00:02Z", capturedAt: date(1) + "T00:00:04Z",
    rankings: { people: [["person", 5]], repos: [["org/project", 6]] }, news: [],
  });
  return { run, issues, telegram, save, output: join(cwd, stem + "-metrics.json") };
}

test("weekly preflight needs no draft, keeps quiet daily moods null and can recover after rollover", async t => {
  const { run, output, telegram } = await fixture(t);
  assert.match(run("--preflight"), /2026-12-28 to 2027-01-03/);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  run("--freeze-metrics");
  const bytes = await readFile(output);
  const metrics = JSON.parse(bytes);
  assert.equal(metrics.participants, 8);
  assert.equal(metrics.days[0].mood, null);
  assert.equal(metrics.sentiment.mood.positive, 10);
  await telegram("2027-01-04");
  run("--freeze-metrics");
  assert.deepEqual(await readFile(output), bytes);
  await writeFile(output, JSON.stringify({ ...metrics, participants: 1000 }));
  assert.throws(() => run("--preflight"), /Invalid weekly participant count/);
});

test("weekly checks stop on incomplete participation or missing daily issues, never write a partial week", async t => {
  const { run, output, telegram, save, issues } = await fixture(t);
  await telegram("2027-01-03", 6);
  assert.throws(() => run("--freeze-metrics"), /Incomplete Telegram window/);
  await telegram("2027-01-04");
  assert.throws(() => run("--freeze-metrics"), /Recover the verified Sunday snapshot/);
  await save("data/discussion-summary.json", { issues: issues.slice(1) });
  assert.throws(() => run("--freeze-metrics"), /Expected one briefing for 2026-12-28/);
  await assert.rejects(readFile(output), { code: "ENOENT" });
});
