// Render once per build. Older downloads can reuse verified public editions.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { localBrowser, pressPage, render } from "./press-renderer.mjs";
import { collectMarkets } from "./edition-markets.mjs";
import { illustrationPrompt } from "./edition-artwork.mjs";
import { buildArchiveEntry, renderKey } from "./edition-assets.mjs";
import { offload, prepareCovers } from "./edition-delivery.mjs";

const publishingArchive = process.argv.includes("--archive");

async function loadEditions() {
  const outfile = path.resolve("node_modules/.cache/nervos-lens/edition-markup.cjs");
  await build({
    entryPoints: ["scripts/edition-markup.tsx"], outfile, bundle: true, packages: "external",
    platform: "node", format: "cjs", jsx: "automatic", loader: { ".css": "empty" },
  });
  return createRequire(import.meta.url)(outfile).editions(Date.now());
}

await collectMarkets();
const { entries: editions, latest } = await loadEditions();
// Keep the local art briefs in sync with the daily task and out of the public files.
if (!process.env.VERCEL) {
  const template = await readFile("scripts/illustration-prompt.txt", "utf8");
  const briefs = editions.filter(entry => entry.artworkLead).map(({ files, artworkLead }) =>
    `## ${files.day}\n\n${illustrationPrompt(template, artworkLead.headline, artworkLead.detail)}`
  );
  await mkdir("output", { recursive: true });
  await writeFile("output/illustration-prompts.md", ["# Nervos Today illustration prompts", ...briefs].join("\n\n") + "\n");
}
const directory = "public/editions";
await mkdir(directory, { recursive: true });
const css = (await Promise.all(["globals", "telegram-summary", "today", "developer-activity", "discussion-notes"].map(
  name => readFile("app/" + name + ".css", "utf8"),
))).join("\n");

const coverVersions = {};
const digestLayouts = {};
const archive = { version: 1, entries: [] };
const templateKey = await renderKey(css);
if (editions.length) {
  const browser = await localBrowser();
  try {
    const page = await pressPage(browser);
    for (const entry of editions) {
      const { visible, version } = await render(page, css, entry, digestLayouts, publishingArchive);
      coverVersions[entry.files.jpg] = version;
      // Mirror and host may have different system fonts. Only offload when
      // both printed the same columns and the same number of complete rows.
      entry.archiveInput.layout = digestLayouts[entry.files.day];
      entry.archiveInput.visibleWatchCount = visible;
      if (publishingArchive) archive.entries.push(await buildArchiveEntry(entry, templateKey, digestLayouts[entry.files.day]));
    }
  } finally {
    await browser.close();
  }
}

if (publishingArchive) {
  if (!archive.entries.length || archive.entries.length !== editions.length) throw new Error("Incomplete edition archive.");
  await writeFile(path.join(directory, "archive-index.json"), JSON.stringify(archive));
}
const covers = publishingArchive ? {} : await prepareCovers(editions, coverVersions);
await writeFile(path.join(directory, "covers.json"), JSON.stringify(covers));
const downloads = !publishingArchive && process.argv.includes("--hosted")
  ? await offload(editions, templateKey, latest?.reportingDate) : [];
await writeFile(path.join(directory, "downloads.json"), JSON.stringify(downloads));
await writeFile(path.join(directory, "digest-layouts.json"), JSON.stringify(digestLayouts));
await writeFile(path.join(directory, "latest.json"), JSON.stringify(latest, null, 2) + "\n");
const dates = [];
const editionSha256 = {};
for (const { files, json } of editions) {
  dates.push(files.day);
  const bytes = JSON.stringify(json, null, 2) + "\n";
  editionSha256[files.day] = createHash("sha256").update(bytes).digest("hex");
  await writeFile(path.join(directory, files.name + ".json"), bytes);
}
await writeFile(path.join(directory, "briefings.json"), JSON.stringify({ version: 1, dates, editionSha256 }) + "\n");
const current = new Set(editions.flatMap(({ files, print }) =>
  [path.basename(files.pdf), path.basename(files.jpg), files.name + ".json",
    ...(print && !publishingArchive ? [path.basename(print)] : [])]));
for (const name of await readdir(directory)) {
  if (/^Nervos-Today-\d{4}-\d{2}-\d{2}(-home)?(-print)?\.(pdf|jpg|json)$/.test(name) && !current.has(name)) {
    await unlink(path.join(directory, name));
  }
}
