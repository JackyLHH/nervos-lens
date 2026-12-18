// Short, plain-text extracts only. Never forward raw HTML or the quoted speaker's remarks.
const entities: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", nbsp: " ", quot: '"', apos: "'", rsquo: "’", lsquo: "‘",
  ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", hellip: "…",
};
const foreignScript = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Devanagari}]/u;

function decode(value: string) {
  return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (_, entity: string) => {
    if (entity[0] !== "#") return entities[entity] ?? " ";
    const code = entity[1] === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
  });
}

function plain(value: string) {
  // HTML in both Discourse cooked content and stored translations can contain
  // nested quotes, link previews and large code blocks. Skip their children.
  let depth = 0;
  const parts = value.slice(0, 65536).split(/(<\/?(?:aside|blockquote|pre|script|style)\b[^>]*>|\[\/?quote\b[^\]]*\])/i);
  const unquoted = parts.filter((part, i) => {
    if (i % 2 === 0) return !depth;
    depth = part[1] === "/" ? Math.max(0, depth - 1) : depth + 1;
    return false;
  }).join(" ");
  return decode(unquoted.replace(/<[^>]+>/g, " "))
    .replace(/^[ \t]*>.*$/gm, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(?:https?:\/\/|www\.)\S+/gi, " ")
    .replace(/[\w.+-]+@[\w.-]+\.\w+/g, "[email]")
    .replace(/\b(?:ck[bt]1[a-z0-9]{25,}|0x[a-f0-9]{40,})\b/gi, "[address]")
    .replace(/(?:^|\s)[*#_~]+\s*|[*_~]{2,}/g, " ")
    .replace(/\s+/g, " ").trim();
}

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

export function talkReplySummary(post: Record<string, unknown>): string | null {
  const locale = typeof post.babel_detected_locale === "string" ? post.babel_detected_locale.toLowerCase() : "";
  if (locale && !/^(?:en(?:[-_].*)?|und|unknown)$/.test(locale)) return null;
  const body = typeof post.cooked === "string" && post.cooked.trim() ? post.cooked : post.raw;
  if (typeof body !== "string") return null;
  const text = plain(body);
  if (!/[a-z]/i.test(text) || foreignScript.test(text)) return null;
  if (text.length <= 210) return text;

  // Prefer a self-contained, substantive sentence. Avoid turning a greeting
  // into the entire preview, and keep negation intact by selecting verbatim.
  const candidates = Array.from(segmenter.segment(text.slice(0, 1800)), s => s.segment.trim());
  const sentence = candidates.find(s => s.length >= 38 && s.length <= 210 && /[.!?]["’”)]?$/.test(s)
    && !/^(?:thanks?|thank you|hi |hello |dear )/i.test(s));
  if (sentence) return sentence;
  const excerpt = text.slice(0, 208);
  const boundary = excerpt.lastIndexOf(" ");
  return (boundary >= 140 ? excerpt.slice(0, boundary) : excerpt).trimEnd() + "…";
}
