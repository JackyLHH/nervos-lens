import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import { revalidateTag, unstable_cache } from "next/cache";

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const sharedSeconds = 300;
const localMs = 10_000;

// Only pass projected, public feed data. Keep Response objects, request headers,
// Blob versions and all write paths out of both caches.
export function publicFeedCache<T extends object>(
  source: "x" | "reddit",
  load: () => Promise<T | null>,
  cacheable: (value: T) => boolean = () => true,
) {
  const tag = "nervos-lens-public-" + source + (source === "reddit" ? "-v2" : "-v1");
  let generation = 0;
  let bypassUntil = 0;
  let active: { scope: string; until: number; promise: Promise<T | null> } | undefined;

  function read(): Promise<T | null> {
    const now = Date.now();
    const scope = createHash("sha256").update(JSON.stringify([
      process.env.VERCEL_PROJECT_ID, process.env.VERCEL_ENV, process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN,
    ])).digest("hex");
    if (active?.scope === scope && active.until > now) return active.promise;

    const version = generation;
    let until = now + localMs;
    let origin: Promise<T | null> | undefined;
    const once = () => origin ??= load();
    const shared = unstable_cache(async () => {
      const value = await once();
      if (!value || !cacheable(value)) return null;
      // The feed may reach 4 MiB. Keep the encoded Data Cache item below 2 MiB.
      const body = (await compress(JSON.stringify(value), { level: 1 })).toString("base64");
      if (generation !== version) throw new Error("Feed changed during read");
      return body.length <= 1_900_000 ? { body, at: now } : null;
    }, [tag, scope], { tags: [tag], revalidate: sharedSeconds });

    async function resolve() {
      if (now < bypassUntil) return once();
      try {
        const hit = await shared();
        // Next may serve a stale entry while refreshing. Join that load for
        // this request too, so a refresh error cannot silently freeze the feed.
        if (!origin && hit && hit.at <= now && now - hit.at < sharedSeconds * 1000) {
          const json = await decompress(Buffer.from(hit.body, "base64"), { maxOutputLength: 5 * 1024 * 1024 });
          until = Math.min(until, hit.at + sharedSeconds * 1000);
          return JSON.parse(json.toString()) as T;
        }
      } catch {
        // A cache outage must not hide a successful Blob read. If Blob itself
        // failed, the same rejected promise reaches the route's normal fallback.
      }
      return once();
    }

    const promise = resolve().then(value => {
      if (generation !== version) return read();
      if (active?.promise === promise) {
        if (value && cacheable(value)) active.until = until;
        else active = undefined;
      }
      return value;
    }).catch(error => {
      if (active?.promise === promise) active = undefined;
      throw error;
    });
    active = { scope, until: Infinity, promise };
    return promise;
  }

  function invalidate() {
    generation++;
    active = undefined;
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      // The write already committed. Do not turn it into a failed receipt.
      bypassUntil = Date.now() + sharedSeconds * 1000;
    }
  }

  return { read, invalidate };
}
