export const coverageLabels = {
  "x:summary-only": "Some X posts were available as summaries only.",
  "x:legacy": "Earlier X searches excluded price calls.",
  "reddit:limited-search": "Reddit search coverage was limited or unconfirmed.",
  "reddit:pending-review": "Some Reddit threads were still awaiting verification.",
  "reddit:headline-only": "Some Reddit posts were available as headlines only.",
  "reddit:partial-comments": "Reddit replies were incomplete.",
  "telegram:pending": "Telegram was unavailable for the issue date.",
  "telegram:partial": "Some Telegram groups or time periods were unavailable.",
  "nervos-talk:partial-stream": "Some forum replies were unavailable.",
  "nervos-talk:headline-only": "Some forum posts were available as titles only.",
  "partial": "Collection was incomplete.",
} as const;

export const platformNames = { x: "X", "nervos-talk": "Nervos Talk", reddit: "Reddit", telegram: "Telegram" };
type Platform = keyof typeof platformNames;
type Tone = "positive" | "neutral" | "negative";
export type SentimentWindow = {
  start: string; end: string; days: number; sources: Platform[]; sample: number;
  topics: { name: string; trend: "up" | "steady" | "down" | null }[];
  mood: Record<Tone, number> | null;
  market: string; ecosystem: string; note: string;
};
export type CommunitySentiment = {
  end: string; partial: boolean; gaps: (keyof typeof coverageLabels)[];
  today: SentimentWindow; week: SentimentWindow;
};

function fields(value: unknown, keys: string): value is Record<string, unknown> {
  const expected = keys.split(" ");
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === expected.length && expected.every(k => Object.hasOwn(value, k));
}
const count = (x: unknown, max: number): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max;
const clean = (s: unknown, max: number): s is string => typeof s === "string" && s.trim() === s
  && s.length <= max && !/[<>@\p{Cc}\p{Cf}]|:\/\/|\b(?:www\.|t\.me\/)|\d{10}/iu.test(s);
const tone = (s: unknown) => typeof s === "string" &&
  ["Limited data", "Neutral", "Mixed", "Excited", "Hopeful", "Optimistic", "Frustrated", "Angry", "Pessimistic", "Concerned"].includes(s);

function validWindow(w: unknown, day: string, days: number) {
  const start = new Date(Date.parse(day) - (days - 1) * 86400000).toISOString().slice(0, 10);
  if (!fields(w, "start end days sources sample topics mood market ecosystem note")
    || w.start !== start || w.end !== day || !count(w.days, days) || !count(w.sample, 1_000_000)
    || w.days > w.sample || Boolean(w.sample) !== Boolean(w.days)
    || !tone(w.market) || !tone(w.ecosystem) || !clean(w.note, 320)
    || !Array.isArray(w.sources) || w.sources.length > w.sample || Boolean(w.sources.length) !== Boolean(w.sample)
    || new Set(w.sources).size !== w.sources.length
    || w.sources.some(s => typeof s !== "string" || !Object.hasOwn(platformNames, s))
    || !Array.isArray(w.topics) || w.topics.length > 5 || (!w.sample && w.topics.length)
    || w.topics.some(t => !fields(t, "name trend") || !clean(t.name, 64) || !t.name
      || !(t.trend === null || t.trend === "up" || t.trend === "steady" || t.trend === "down"))) return false;
  const m = w.mood;
  return m === null || (w.sample >= 5 && fields(m, "positive neutral negative") && count(m.positive, 100)
    && count(m.neutral, 100) && count(m.negative, 100) && m.positive + m.neutral + m.negative === 100);
}

// Shared by the publishing CLI and the public reader. Reject unknown fields,
// including accidental copies of private message records.
export function isCommunitySentiment(value: unknown, day: string): value is CommunitySentiment {
  if (!fields(value, "end partial gaps today week") || value.end !== day || !Number.isFinite(Date.parse(day))
    || typeof value.partial !== "boolean" || !Array.isArray(value.gaps)
    || value.gaps.some(g => typeof g !== "string" || !Object.hasOwn(coverageLabels, g))
    || (!value.partial && value.gaps.length)
    || !validWindow(value.today, day, 1) || !validWindow(value.week, day, 7)) return false;
  const { today, week, partial } = value as CommunitySentiment;
  return week.sample >= today.sample && (partial || (week.days === 7 && today.sources.length === 4))
    && (!partial || [...today.topics, ...week.topics].every(t => t.trend === null));
}
