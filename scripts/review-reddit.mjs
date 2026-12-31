// Run from the publisher checkout on the Mac. Send only the reviewed metadata
// and a short-lived request signature to the fixed production origin.
import { readFile, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { siteOrigin } from "../lib/site-origins.ts";
import { signRedditReview } from "../lib/reddit-review-auth.ts";

async function main([flag, file, ...extra]) {
  const action = flag?.startsWith("--") ? flag.slice(2) : undefined;
  const retry = action === "retry-failed";
  const decision = action === "decisions-plan" || action === "decisions-apply";
  if ((!decision && !["--queue", "--plan", "--apply", "--retry-failed"].includes(flag)) || extra.length
    || Boolean(file) !== (action === "plan" || action === "apply" || decision)) {
    throw new Error("Usage: node scripts/review-reddit.mjs --queue | --plan FILE | --apply FILE | --decisions-plan FILE | --decisions-apply FILE | --retry-failed");
  }

  const rows = file ? JSON.parse(await readFile(file, "utf8")) : undefined;
  if (decision && (!Array.isArray(rows) || !rows.length || rows.length > 50 || rows.some(row =>
    !row || typeof row.url !== "string" || !["pending", "excluded"].includes(row.status)
    || Object.keys(row).some(field => !["url", "status"].includes(field))))) {
    throw new Error("Expected 1–50 thread URLs with pending or excluded status.");
  }
  if (!decision && file && (!Array.isArray(rows) || !rows.length || rows.length > 50 || rows.some(row =>
    !row || typeof row.url !== "string" || typeof row.title !== "string" || typeof row.published !== "string"
    || Object.keys(row).some(field => !["url", "title", "published", "score", "replyCount"].includes(field))
    || (row.score != null && !Number.isSafeInteger(row.score))
    || (row.replyCount != null && !Number.isSafeInteger(row.replyCount))))) {
    throw new Error("Expected a JSON array of 1–50 reviewed Reddit threads.");
  }
  const slotMs = 12 * 60 * 60 * 1000;
  const body = JSON.stringify(retry ? { action, slot: Math.floor(Date.now() / slotMs) * slotMs } : { action, rows });
  if (Buffer.byteLength(body) > 96 * 1024) throw new Error("Split the review into smaller batches.");
  const keyFile = join(homedir(), "Library/Application Support/Nervos Lens/administrator-key.txt");
  const meta = await lstat(keyFile);
  if (!meta.isFile() || (meta.mode & 0o077) || meta.uid !== process.getuid() || meta.size > 128) {
    throw new Error("Expected a private, owner-only administrator key file.");
  }
  const key = (await readFile(keyFile, "utf8")).trim();
  const endpoint = siteOrigin + "/api/reddit";
  const result = await fetch(endpoint, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(retry ? 50_000 : 20_000),
    headers: { "Content-Type": "application/json", "X-Reddit-Review": signRedditReview(key, body) },
    body,
  });
  if (!result.ok && !(retry && result.status === 502)) throw new Error("Reddit review returned HTTP " + result.status + ".");
  const receipt = await result.json();
  console.log(JSON.stringify(receipt));
  if (retry && (!result.ok || receipt.providers?.tavily?.status !== "success"
    || receipt.providers?.serpapi?.status !== "success")) process.exitCode = 1;
  if (action !== "apply") return;

  // Confirm visibility using the same public read consumed by both daily jobs.
  // A different function instance can retain a public response for ten seconds.
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(4500);
    const response = await fetch(endpoint, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!response.ok) continue;
    const feed = await response.json();
    const all = new Map(feed.items.map(item => [item.id, item]));
    if (feed.preview === false && feed.status !== "degraded" && all.size === feed.items.length
      && receipt.ids.every(id => all.get(id)?.publishedAtEstimated === false)
      && rows.every(row => {
        const id = "reddit:" + /\/comments\/([a-z0-9]+)/i.exec(row.url)?.[1]?.toLowerCase();
        const topic = all.get(id);
        return topic?.publishedAt.startsWith(row.published)
          && (row.score == null || topic.score === row.score)
          && (row.replyCount == null || topic.replyCount === row.replyCount);
      })) return;
  }
  throw new Error("Check the public Reddit snapshot before retrying an import.");
}

main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof SyntaxError ? "Invalid JSON." : error.message);
  process.exitCode = 1;
});
