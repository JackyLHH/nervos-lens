// Render once per build. Older downloads can reuse verified public editions.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import { PDFDocument } from "pdf-lib";
import { chromium } from "playwright-core";
import { balanceDigest, digestWidths } from "../lib/digest-layout.ts";
import { compactWatchCount, fitWatchList } from "../lib/watch-layout.ts";
import { collectMarkets } from "./edition-markets.mjs";
import { illustrationPrompt } from "./edition-artwork.mjs";
import { buildArchiveEntry, renderKey } from "./edition-assets.mjs";
import { offload, prepareCovers } from "./edition-delivery.mjs";

const publishingArchive = process.argv.includes("--archive");

async function localBrowser() {
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH });
  if (process.platform !== "linux") return chromium.launch({ channel: "chrome" });
  const { default: headless } = await import("@sparticuz/chromium");
  return chromium.launch({ executablePath: await headless.executablePath(), args: headless.args });
}

async function loadEditions() {
  const outfile = path.resolve("node_modules/.cache/nervos-lens/edition-markup.cjs");
  await build({
    entryPoints: ["scripts/edition-markup.tsx"], outfile, bundle: true, packages: "external",
    platform: "node", format: "cjs", jsx: "automatic", loader: { ".css": "empty" },
  });
  return createRequire(import.meta.url)(outfile).editions(Date.now());
}

async function singlePage(page, maxHeight) {
  // Reflow at the same print width, reducing scale only if the complete
  // content really spans more than one page. Never truncate a longer issue.
  const height = await page.locator(".today-content").evaluate(node => node.getBoundingClientRect().height);
  let scale = Math.min(1, maxHeight / height);
  while (scale >= 0.1) {
    const pdf = await page.pdf({ format: "A4", printBackground: true, scale });
    if ((await PDFDocument.load(pdf)).getPageCount() === 1) return pdf;
    scale *= 0.96;
  }
  throw new Error("Unable to fit the full newspaper on A4.");
}

async function render(page, css, { files, markup, print, watchCount, json }, layouts) {
  const width = 725;
  const maxHeight = 1050;
  await page.setViewportSize({ width: width + 60, height: 300 });
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <base href="https://press.invalid/"><title>Nervos Today · ${files.day}</title>
    <style>${css}
      @page { margin: 9mm; }
      body { min-height: 0; margin: 0 auto; width: ${width}px; }
      html.jpg { background: var(--grain), var(--surface); padding: 30px; }
      html.jpg body { background: transparent; }
    </style></head>`;
  const load = () => page.setContent(head + "<body>" + markup(layouts[files.day]) + "</body></html>");
  await load();
  // The shared sheet also supplies the column assignment for the reader.
  if (!layouts[files.day]) {
    const samples = await page.locator(".today-summary-group").evaluateAll(async (sections, widths) => {
      if (sections.length < 2) return { 50: sections.map(() => 0) };
      await document.fonts.ready;
      const grid = document.querySelector(".summary-columns");
      const samples = {};
      for (const width of widths) {
        // Give both columns the test width so every category is measured
        // once at each width, regardless of its initial side.
        grid.style.gridTemplateColumns = `repeat(2, calc(${width}% - var(--column-gap)))`;
        const heights = [];
        for (const section of sections) {
          heights[Number(section.dataset.groupIndex)] = section.getBoundingClientRect().height;
        }
        samples[width] = heights;
      }
      grid.style.removeProperty("grid-template-columns");
      return samples;
    }, digestWidths);
    layouts[files.day] = balanceDigest(samples);
    if (samples[50].length >= 2) await load();
  }
  await page.evaluate(async () => {
    await Promise.all([...document.images].map(image => image.decode()));
    await document.fonts.ready;
    if (!document.fonts.check("50pt Chomsky") || !document.fonts.check("12pt Newsreader")) {
      throw new Error("Newspaper fonts failed to load");
    }
    if (document.body.scrollWidth > document.body.clientWidth + 1) throw new Error("Newspaper overflows");
  });
  if (json.developerActivity !== undefined) {
    const board = page.locator(".developer-activity");
    const snapshot = json.developerActivity;
    if (!await board.isVisible() || (snapshot && (
      await board.locator(".nl-rankings section:first-child li:visible").count() !== snapshot.day.projects.length ||
      await board.locator(".nl-rankings section:last-child li:visible").count() !== snapshot.day.people.length ||
      await board.locator(".nl-new li:visible").count() !== snapshot.news.length
    ))) throw new Error("Incomplete Developer Activity for " + files.name);
  }
  let visible = 0;
  if (watchCount) {
    const list = page.locator(".follow-ups > ul");
    visible = await list.evaluate(fitWatchList, compactWatchCount);
    if (await list.locator("li").count() !== watchCount || visible < 1 ||
        await list.locator("li:visible").count() !== visible ||
        !await page.locator(".watch-heading a[href^='https://'][href$='report=watch']").isVisible()) {
      throw new Error("Incomplete What to Watch section for " + files.name);
    }
  }
  const pdf = await singlePage(page, maxHeight);
  // The print button uses just the current front page, on white paper.
  // Capture it before adding the paper texture and margins for sharing.
  if (print && !publishingArchive) {
    await page.locator(".today-content").screenshot({ path: "public" + print, type: "jpeg", quality: 95 });
  }
  await page.evaluate(() => document.documentElement.classList.add("jpg"));
  const jpg = await page.screenshot({ type: "jpeg", quality: 92, fullPage: true, animations: "disabled" });
  await Promise.all([writeFile("public" + files.pdf, pdf), writeFile("public" + files.jpg, jpg)]);
  console.log(path.basename(files.pdf), "· 1 A4 page ·", Math.round(jpg.byteLength / 1024), "KB JPG");
  return { visible, version: createHash("sha256").update(jpg).digest("hex").slice(0, 12) };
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
    const page = await browser.newPage({ viewport: { width: 762, height: 300 }, deviceScaleFactor: 3 });
    await page.emulateMedia({ media: "print", reducedMotion: "reduce" });
    // Serve originals from disk, including Next's scaled image requests.
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      const asset = url.pathname === "/_next/image" ? url.searchParams.get("url") : url.pathname;
      if (url.origin !== "https://press.invalid" || !/^\/press\/[a-z0-9-]+\.(png|otf|ttf|svg)$/.test(asset ?? "")) {
        return route.abort();
      }
      return route.fulfill({ path: "public" + asset, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    for (const entry of editions) {
      const { visible, version } = await render(page, css, entry, digestLayouts);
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
