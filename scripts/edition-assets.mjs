import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// A changed layout, font or correction must invalidate the old print files.
// Use semantic inputs instead of browser-generated PDF timestamps or JSX IDs.
export async function renderKey(css) {
  const hash = createHash("sha256").update(css);
  for (const file of [
    "app/today.tsx", "app/sentiment-column.tsx", "app/telegram-summary.tsx", "app/developer-activity.tsx",
    "app/discussion-notes.tsx", "lib/discussion-notes.ts", "lib/watch-layout.ts", "lib/site-origins.ts",
    "lib/digest-layout.ts", "lib/edition.ts", "scripts/edition-markup.tsx", "scripts/render-editions.mjs",
    "scripts/press-renderer.mjs",
    "public/press/edition.svg", "public/press/paper.svg", "public/press/chomsky.otf", "public/press/newsreader.ttf",
  ]) hash.update(await readFile(file));
  return hash.digest("hex");
}

export async function describeAsset(path) {
  const bytes = await readFile("public" + path);
  return { path, size: bytes.length, sha256: sha(bytes) };
}

export function editionKey(entry, templateKey, art) {
  return sha(JSON.stringify([templateKey, entry.archiveInput, art]));
}

export async function buildArchiveEntry(entry, templateKey, layout) {
  const { day, jpg, pdf } = entry.files;
  const files = await Promise.all([jpg, pdf].map(describeAsset));
  const art = entry.artwork && await describeAsset(entry.artwork);
  if (art) files.push(art);
  return { day, key: editionKey(entry, templateKey, art), layout, files };
}
