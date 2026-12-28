import { createHash } from "node:crypto";
import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { crc32, inflateSync } from "node:zlib";
import { editionArtworkPath } from "../lib/edition-artwork.ts";

export function illustrationPrompt(template, headline, detail) {
  if (!headline?.trim() || !detail?.trim() || !template.includes("{{LEAD}}")) {
    throw new Error("Expected the illustration template and a verified Top Story.");
  }
  return template.replace("{{LEAD}}", () => JSON.stringify({ headline, detail })).trim();
}

// Run after --compare-base, which verifies the full history and the 60-day cutoff.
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

function validatePng(png) {
  const width = 1536, height = 1024;
  if (png.length < 57 || png.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452"
      || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    throw new Error("Expected a complete 1536 × 1024 PNG.");
  }
  const depth = png[24], color = png[25], interlace = png[28];
  const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[color]?.includes(depth) || png[26] || png[27] || interlace > 1) {
    throw new Error("Invalid PNG header.");
  }
  let palette = false, ended = false, previous;
  const data = [];
  for (let offset = 8; offset < png.length;) {
    if (offset + 12 > png.length) throw new Error("Truncated PNG chunk.");
    const size = png.readUInt32BE(offset);
    const type = png.toString("latin1", offset + 4, offset + 8);
    const end = offset + 8 + size;
    if (end + 4 > png.length || !/^[A-Za-z]{4}$/.test(type)) throw new Error("Invalid PNG chunk.");
    if (crc32(png.subarray(offset + 4, end)) !== png.readUInt32BE(end)) throw new Error("PNG CRC mismatch: " + type);
    if (type === "PLTE") {
      if (palette || data.length || color === 0 || color === 4 || !size || size > 768 || size % 3
          || (color === 3 && size / 3 > 2 ** depth)) throw new Error("Invalid PNG palette.");
      palette = true;
    } else if (type === "IDAT") {
      if ((data.length && previous !== "IDAT") || (color === 3 && !palette)) throw new Error("Invalid PNG IDAT order.");
      data.push(png.subarray(offset + 8, end));
    } else if (type === "IEND") {
      if (size || end + 4 !== png.length) throw new Error("Invalid PNG end.");
      ended = true;
    } else if (offset !== 8 && /^[A-Z]/.test(type)) {
      throw new Error("Unexpected critical PNG chunk: " + type);
    }
    previous = type;
    offset = end + 4;
  }
  if (!ended || !data.length) throw new Error("Incomplete PNG.");

  // Bound decompression to the exact scanlines for this canvas, including the
  // filter byte on each row. Both dimensions are multiples of all Adam7 steps.
  const bits = depth * [1, 0, 3, 1, 2, 0, 4][color];
  const steps = interlace ? [[8, 8], [8, 8], [4, 8], [4, 4], [2, 4], [2, 2], [1, 2]] : [[1, 1]];
  const passes = steps.map(([x, y]) => ({ stride: 1 + width / x * bits / 8, rows: height / y }));
  const expected = passes.reduce((sum, { stride, rows }) => sum + stride * rows, 0);
  let pixels;
  try {
    pixels = inflateSync(Buffer.concat(data), { maxOutputLength: expected });
  } catch (cause) {
    throw new Error("Invalid PNG compressed data.", { cause });
  }
  if (pixels.length !== expected) throw new Error("Incomplete PNG scanlines.");
  let start = 0;
  for (const { stride, rows } of passes) {
    for (let row = 0; row < rows; row++, start += stride) {
      if (pixels[start] > 4) throw new Error("Invalid PNG scanline filter.");
    }
  }
}

export async function checkArtwork(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error("Expected a regular PNG up to 8 MiB.");
  const png = await readFile(file);
  validatePng(png);
  const press = join(import.meta.dirname, "../public/press");
  const target = await realpath(file);
  for (const entry of await readdir(press, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.png$/i.test(entry.name)) continue;
    const other = join(press, entry.name);
    if ((await lstat(other)).size !== png.length || await realpath(other) === target) continue;
    if (png.equals(await readFile(other))) throw new Error("Artwork duplicates an existing PNG: " + entry.name);
  }
  const gitBlobSha = createHash("sha1").update(`blob ${png.length}\0`).update(png).digest("hex");
  return { gitBlobSha, bytes: png.length };
}

export async function checkPublication(files, changed, editions) {
  const expected = ["data/discussion-summary.json", ...files.add, ...files.remove];
  if (editions && changed.includes("data/project-registry.json")) {
    const { checkRegistryPublication, registryPath } = await import("./project-registry.mjs");
    await checkRegistryPublication(editions.base, editions.candidate);
    expected.push(registryPath);
  }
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
  if (command === "--verify" && first && !second) {
    console.log(JSON.stringify(await checkArtwork(first)));
    return;
  }
  if (command === "--prompt") {
    const issue = await json(first);
    const template = await readFile(new URL("./illustration-prompt.txt", import.meta.url), "utf8");
    console.log(illustrationPrompt(template, issue.cover?.headline, issue.highlights[0]?.detail));
    return;
  }
  if (command !== "--plan" && command !== "--check") {
    throw new Error("Use --prompt <issue>, --verify <png> or --plan|--check <base archive> <candidate archive>.");
  }
  const base = await json(first), candidate = await json(second);
  const files = publicationFiles(base, candidate);
  if (command === "--check") {
    process.stdin.setEncoding("utf8");
    let paths = "";
    for await (const chunk of process.stdin) paths += chunk;
    await checkPublication(files, paths.split("\0").filter(Boolean), { base, candidate });
  }
  console.log(JSON.stringify(files));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2));
}
