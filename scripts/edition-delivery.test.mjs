import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { matchPublishedMedia, publishedMedia, offload } from "./edition-delivery.mjs";
import { editionKey } from "./edition-assets.mjs";

const asset = "Nervos-Today-2026-12-17";
const day = "2026-12-17", latest = "2026-12-18";
const pdf = "/editions/" + asset + ".pdf";
const jpg = "/editions/" + asset + ".jpg";
const entry = { files: { day, jpg, pdf }, archiveInput: { text: "Published" } };
const art = { path: "/press/lead-" + day + ".png", size: 3000, sha256: "b".repeat(64) };
const item = { day, files: [art, ...[pdf, jpg].map(path => ({ path, size: 10, sha256: "a".repeat(64) }))],
  key: editionKey(entry, "layout", art), layout: { split: 50, columns: [[0], [1]] } };
const { outputFiles } = await build({ entryPoints: ["lib/edition-download.ts"], write: false, bundle: true, platform: "node", format: "esm" });
const { editionDownload } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

test("only previously mirrored, unchanged archive issues are eligible", async () => {
  const now = Date.parse("2026-12-19");
  const mirror = await publishedMedia(async () => Response.json({ version: 1, entries: [item] }), now);
  assert.equal(matchPublishedMedia(entry, latest, "layout", art, mirror), true);
  assert.equal(matchPublishedMedia(entry, day, "layout", art, mirror), false);
  assert.equal(matchPublishedMedia({ ...entry, archiveInput: {} }, latest, "layout", art, mirror), false);
  assert.equal(matchPublishedMedia(entry, latest, "changed", art, mirror), false);
  assert.equal(matchPublishedMedia(entry, latest, "layout", { ...art, size: 7 }, mirror), false);
  assert.deepEqual(await publishedMedia(async () => new Response(null, { status: 404 }), now), []);
  assert.deepEqual(await publishedMedia(async () => Response.json({ version: 1, entries: [] }), now), []);
  assert.deepEqual(await offload([], "template", day), []);
});

test("only allowlisted same-origin downloads reach the fixed public origin", async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push(url);
    assert.equal(init.headers, undefined);
    assert.equal(init.redirect, "error");
    return new Response("jpeg", { headers: { "Content-Type": "image/jpeg", "Set-Cookie": "bad" } });
  };
  for (const name of ["latest.json", "../" + asset + ".jpg", asset + ".pdf", asset + "-home.jpg"]) {
    assert.equal((await editionDownload(name, [jpg], fetcher)).status, 404);
  }
  assert.equal(calls.length, 0);
  const result = await editionDownload(asset + ".jpg", [jpg], fetcher);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("set-cookie"), null);
  assert.deepEqual(calls, ["https://jackylhh.github.io/nervos-lens" + jpg]);
});

test("a PDF can fall back to the permanent archive, errors stay uncached", async () => {
  const calls = [];
  const result = await editionDownload(asset + ".pdf", [pdf], async url => {
    calls.push(url);
    return calls.length === 1 ? new Response("html") : new Response("%PDF-", { headers: { "Content-Type": "application/octet-stream" } });
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "application/pdf");
  assert.equal(calls[1], "https://raw.githubusercontent.com/JackyLHH/nervos-lens-archive/main/2026/12/2026-12-17/" + asset + ".pdf");
  const failed = await editionDownload(asset + ".pdf", [pdf], async () => { throw new Error("offline"); });
  assert.equal(failed.status, 503);
  assert.equal(failed.headers.get("cache-control"), "no-store");
});
