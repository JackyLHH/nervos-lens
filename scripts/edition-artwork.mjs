import { lstat, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { editionArtworkPath } from "../lib/edition-artwork.ts";

export function illustrationPrompt(template, headline, detail) {
  if (!headline?.trim() || !detail?.trim() || !template.includes("{{LEAD}}")) {
    throw new Error("Expected the illustration template and a verified Top Story.");
  }
  return template.replace("{{LEAD}}", () => JSON.stringify({ headline, detail })).trim();
}

// Run after --compare-base, which verifies the full history and the 100-day cutoff.
// The date determines the path. An issue never gets to supply a filename or URL.
export function publicationFiles(base, candidate) {
  const files = { add: [], remove: [] };
  const path = issue => "public" + editionArtworkPath(issue.windowStart);
  const previous = base.issues[0];
  const latest = candidate.issues[0];
  const retained = new Set(candidate.issues.map(issue => issue.windowStart));
  for (const issue of base.issues) {
    if (issue.cover && !retained.has(issue.windowStart)) files.remove.push(path(issue));
  }
  const sameLead = previous?.cover && previous.windowStart === latest?.windowStart
    && isDeepStrictEqual(previous.highlights[0], latest.highlights[0]);
  if (latest?.cover && !sameLead) {
    files.add.push(path(latest));
  }
  return files;
}

export async function checkArtwork(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error("Expected a regular PNG up to 8 MiB.");
  const png = await readFile(file);
  if (png.length < 57 || png.subarray(0, 16).toString("hex") !== "89504e470d0a1a0a0000000d49484452"
      || png.readUInt32BE(16) !== 1536 || png.readUInt32BE(20) !== 1024
      || png.subarray(-12).toString("hex") !== "0000000049454e44ae426082") {
    throw new Error("Expected a complete 1536 × 1024 PNG for " + file);
  }
  // The newspaper renderer also decodes the image before producing the PDF and JPG.
}

export async function checkPublication(files, changed) {
  const expected = ["data/discussion-summary.json", ...files.add, ...files.remove];
  if (!isDeepStrictEqual([...changed].sort(), expected.sort())) {
    throw new Error("Expected exactly these daily publication files: " + expected.join(", "));
  }
  for (const file of files.add) await checkArtwork(file);
  for (const file of files.remove) {
    const stat = await lstat(file).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (stat) throw new Error("Expired illustration still present: " + file);
  }
}

async function main([command, first, second]) {
  const json = async file => JSON.parse(await readFile(file, "utf8"));
  if (command === "--prompt") {
    const issue = await json(first);
    const template = await readFile(new URL("./illustration-prompt.txt", import.meta.url), "utf8");
    console.log(illustrationPrompt(template, issue.cover?.headline, issue.highlights[0]?.detail));
    return;
  }
  if (command !== "--plan" && command !== "--check") {
    throw new Error("Use --prompt <issue> or --plan|--check <base archive> <candidate archive>.");
  }
  const files = publicationFiles(await json(first), await json(second));
  if (command === "--check") {
    process.stdin.setEncoding("utf8");
    let paths = "";
    for await (const chunk of process.stdin) paths += chunk;
    await checkPublication(files, paths.split("\0").filter(Boolean));
  }
  console.log(JSON.stringify(files));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2));
}
