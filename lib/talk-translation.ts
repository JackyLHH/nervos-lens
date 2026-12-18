import { unstable_cache } from "next/cache";
import { talkReplySummary } from "./talk-reply-summary";

const maxBytes = 256 * 1024;

// Anonymous reads of translations already made public by Nervos Talk. Never
// request a new translation or send post text to an external translation API.
const cachedTranslation = unstable_cache(async (postId: number, version: string) => {
  if (!Number.isSafeInteger(postId) || postId < 1 || !version) return null;
  const response = await fetch(`https://talk.nervos.org/babel-reunited/posts/${postId}/translations/en.json`, {
    headers: { Accept: "application/json", "User-Agent": "NervosLens/1.0" },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("application/json")
    || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Forum translation unavailable");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) return null;
      json += decoder.decode(value, { stream: true });
    }
    const translation = JSON.parse(json + decoder.decode())?.post_translation;
    if (translation?.language !== "en" || typeof translation.translated_content !== "string") return null;
    return talkReplySummary({ cooked: translation.translated_content });
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}, ["talk-translation-v1"], { revalidate: 3600 });

export function readTalkTranslation(postId: number, version: string) {
  return cachedTranslation(postId, version).catch(() => null);
}
