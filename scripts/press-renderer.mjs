// The daily and weekly editions share typography, measurements and A4 pagination.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { chromium } from "playwright-core";
import { balanceDigest, digestWidths } from "../lib/digest-layout.ts";
import { compactWatchCount, fitWatchList } from "../lib/watch-layout.ts";

export async function localBrowser() {
  if (process.env.CHROME_PATH) return chromium.launch({ executablePath: process.env.CHROME_PATH });
  if (process.platform !== "linux") return chromium.launch({ channel: "chrome" });
  const { default: headless } = await import("@sparticuz/chromium");
  return chromium.launch({ executablePath: await headless.executablePath(), args: headless.args });
}

export async function pressPage(browser) {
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
  return page;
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

export async function render(page, css, { files, markup, print, watchCount, json, width = 725 }, layouts, publishingArchive = false) {
  const maxHeight = 1050;
  await page.setViewportSize({ width: width + 60, height: 300 });
  const head = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <base href="https://press.invalid/"><title>${files.label ?? "Nervos Today · " + files.day}</title>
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
