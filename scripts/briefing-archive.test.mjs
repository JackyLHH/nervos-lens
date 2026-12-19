import assert from "node:assert/strict";
import test from "node:test";
import { analysisDays } from "../lib/analysis.ts";
import {
  archiveFileUrl, archiveFolderUrl, briefingArchive, fullArchiveUrl, siteArchiveIssues, siteArchiveLimit,
} from "../lib/briefing-archive.ts";

const iso = offset => new Date(Date.parse("2028-03-31") - offset * 86_400_000).toISOString();
const issue = offset => ({ windowStart: iso(offset), windowEnd: iso(offset - 1) });
const routeDay = row => row.windowEnd.slice(0, 10);

test("the website counts published issues, even across gaps, without mutating the source", () => {
  const newestFirst = Array.from({ length: 24 }, (_, i) => issue(i * 2));
  const source = Object.freeze([...newestFirst].reverse());
  assert.equal(siteArchiveLimit, 17);
  assert.deepEqual(siteArchiveIssues(source), newestFirst.slice(0, 17));
  assert.deepEqual(siteArchiveIssues(newestFirst.slice(0, 4)), newestFirst.slice(0, 4));
  assert.deepEqual(siteArchiveIssues([]), []);
  assert.equal(briefingArchive(source).href(routeDay(newestFirst[16])), "/?view=digest&day=" + routeDay(newestFirst[16]));
  assert.equal(briefingArchive(source).href(routeDay(issue(3))), undefined);
});

test("all 60 Analysis days link to the correct edition, including the 17/18 boundary", () => {
  const issues = Array.from({ length: 60 }, (_, i) => issue(i));
  const archive = briefingArchive(issues);
  const history = analysisDays(issues);
  assert.equal(history.length, 60);
  assert.equal(archive.local.size, 17);
  for (const [i, day] of history.reverse().entries()) {
    assert.equal(day.issueDay, routeDay(issues[i]));
    assert.equal(archive.href(day.issueDay), i < 17
      ? "/?view=digest&day=" + day.issueDay : archiveFolderUrl(day.date));
    assert.equal(archive.externalDay(day.issueDay), i < 17 ? null : day.date);
  }
});

test("old bookmarks use the preceding UTC date only outside a complete website index", () => {
  const issues = Array.from({ length: 17 }, (_, i) => issue(i));
  const archive = briefingArchive(issues);
  assert.equal(archive.externalDay("2028-03-01"), "2028-02-29");
  assert.equal(archive.externalDay("2027-01-01"), "2026-12-31");
  assert.equal(briefingArchive(issues.slice(0, 16)).externalDay("2027-01-01"), null);
  for (const day of ["", "0000-01-01", "2027-02-29", "2028-04-02", "../2028-02-28"]) {
    assert.equal(archive.href(day), undefined);
    assert.equal(archive.externalDay(day), null);
  }
});

test("GitHub URLs are restricted to the public archive and exact reporting-day files", () => {
  assert.equal(fullArchiveUrl, "https://github.com/JackyLHH/nervos-lens-archive");
  assert.equal(archiveFolderUrl("2028-02-29"), fullArchiveUrl + "/tree/main/2028/02/2028-02-29/");
  for (const ext of ["md", "pdf", "json"]) {
    assert.equal(archiveFileUrl("2028-02-29", ext),
      "https://raw.githubusercontent.com/JackyLHH/nervos-lens-archive/main/2028/02/2028-02-29/Nervos-Today-2028-02-29." + ext);
  }
  assert.throws(() => archiveFolderUrl("2027-02-29"), /Invalid reporting date/);
  assert.throws(() => archiveFileUrl("2028-02-29", "md?x"), /Invalid archive format/);
});
