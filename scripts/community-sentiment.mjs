import { coverageLabels } from "../lib/community-sentiment.ts";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const sources = ["x", "nervos-talk", "reddit", "telegram"];
const stances = ["positive", "neutral", "negative"];
const shift = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const validDate = day => typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day)
  && Number.isFinite(Date.parse(day)) && shift(day, 0) === day;

// Only editorial topic labels and notes may pass through to the public snapshot.
function publicText(value, limit) {
  if (typeof value !== "string" || value.length > limit || /[<>@\p{Cc}\p{Cf}]|:\/\/|\b(?:www\.|t\.me\/)|\d{10}/iu.test(value)) {
    throw new Error("Expected a short, public label or note without identifiers, links or markup.");
  }
  return value.trim().replace(/ +/g, " ");
}

function normalize(item, index) {
  if (!validDate(item?.day) || !sources.includes(item.source)
    || !(Number.isSafeInteger(item.id) || (typeof item.id === "string" && item.id.trim()))
    || !Array.isArray(item.topics) || ![...stances, null].includes(item.sentiment)
    || !["market", "ecosystem", "other"].includes(item.sentimentTarget)
    || (item.isPromotion != null && typeof item.isPromotion !== "boolean")
    || (item.confidence != null && !(Number.isFinite(item.confidence) && item.confidence >= 0 && item.confidence <= 1))
    || (item.engagement != null && !(Number.isFinite(item.engagement) && item.engagement >= 0))) {
    throw new Error(`Invalid sentiment input at item ${index + 1}.`);
  }
  const author = String(item.author ?? "").trim().toLowerCase().replace(/^@/, "");
  const id = `${item.source}:${item.id}`;
  const speaker = author ? `${item.source}:author:${author}` : null;
  const confidence = item.confidence ?? 1;
  return {
    id, day: item.day, source: item.source, speaker, group: item.duplicateGroup,
    topics: item.topics.map(topic => publicText(topic, 64)).filter(Boolean),
    target: item.sentimentTarget, stance: confidence >= 0.55 ? item.sentiment : null,
    emotion: String(item.emotion ?? "").trim().toLowerCase(),
    weight: confidence * (item.isPromotion ? 0.25 : 1),
    engagement: Math.log1p(Math.min(10_000, item.engagement ?? 0)),
  };
}

function distinct(rows, key) {
  const seen = new Set();
  return rows.filter(row => {
    const identity = key(row);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function select(items, start, end) {
  const rows = items.filter(row => row.day >= start && row.day <= end && row.weight > 0
    && (row.stance || row.topics.length));
  return distinct(distinct(rows, row => row.id), row => row.group ? `group:${row.group}` : row.id);
}

// Count one vote per stance, author, target and UTC day. Anonymous posts
// contribute text but cannot establish an arbitrary number of distinct voices.
function distribution(rows, target) {
  const votes = distinct(rows.filter(row => row.stance && (!target || row.target === target)),
    row => JSON.stringify([row.day, row.speaker ?? row.id, row.stance, row.target]));
  const reliable = votes.filter(row => row.weight >= 0.55);
  const voices = new Set(reliable.map(row => row.speaker ?? row.source));
  if (reliable.length < 5 || voices.size < 3) return null;

  // Each source's total weight grows with sample size but approaches 8.
  const counts = { positive: 0, neutral: 0, negative: 0 };
  const emotions = new Map();
  for (const source of sources) {
    const batch = votes.filter(row => row.source === source);
    for (const row of batch) {
      const weight = row.weight / (1 + batch.length / 8);
      counts[row.stance] += weight;
      emotions.set(row.emotion, (emotions.get(row.emotion) ?? 0) + weight);
    }
  }
  const total = counts.positive + counts.neutral + counts.negative;
  return { counts, emotions, total };
}

function percentages(result) {
  if (!result) return null;
  const raw = stances.map(key => 100 * result.counts[key] / result.total);
  const values = raw.map(Math.floor);
  const order = [0, 1, 2].sort((a, b) => (raw[b] - values[b]) - (raw[a] - values[a]));
  const remaining = 100 - values.reduce((sum, n) => sum + n, 0);
  for (const index of order.slice(0, remaining)) values[index]++;
  return Object.fromEntries(stances.map((key, index) => [key, values[index]]));
}

function tone(result) {
  if (!result) return "Limited data";
  const { counts: { positive, negative, neutral }, emotions, total } = result;
  if (neutral / total >= 0.6) return "Neutral";
  if (Math.abs(positive - negative) / total < 0.2) return "Mixed";
  if (positive > negative) {
    if ((emotions.get("excitement") ?? 0) / total >= 0.4) return "Excited";
    if ((emotions.get("anticipation") ?? 0) / total >= 0.4) return "Hopeful";
    return "Optimistic";
  }
  if ((emotions.get("frustration") ?? 0) / total >= 0.4) return "Frustrated";
  if ((emotions.get("anger") ?? 0) / total >= 0.4) return "Angry";
  if ((emotions.get("pessimism") ?? 0) / total >= 0.4) return "Pessimistic";
  return "Concerned";
}

function topicStats(rows) {
  const stats = new Map();
  const speakers = new Set();
  const volume = new Map();
  for (const row of rows) {
    const key = row.day + row.source;
    volume.set(key, (volume.get(key) ?? 0) + 1);
  }
  for (const row of rows) {
    const weight = row.weight / Math.sqrt(Math.max(1, volume.get(row.day + row.source) / 20));
    for (const name of row.topics) {
      const key = name.toLowerCase();
      const speaker = JSON.stringify([key, row.day, row.speaker ?? row.id]);
      if (speakers.has(speaker)) continue;
      speakers.add(speaker);
      if (!stats.has(key)) stats.set(key, { name, authors: new Map(), platforms: new Map(), mentions: 0, engagement: 0 });
      const topic = stats.get(key);
      const author = row.speaker ?? row.source;
      topic.authors.set(author, Math.max(topic.authors.get(author) ?? 0, weight));
      topic.platforms.set(row.source, Math.min(1, (topic.platforms.get(row.source) ?? 0) + weight));
      topic.mentions += weight;
      topic.engagement += row.engagement * weight;
    }
  }
  const sum = values => [...values].reduce((total, value) => total + value, 0);
  const total = sum([...stats.values()].map(topic => topic.mentions));
  return new Map([...stats].map(([key, topic]) => [key, {
    name: topic.name, voices: sum(topic.authors.values()), frequency: topic.mentions,
    spread: sum(topic.platforms.values()), engagement: topic.engagement, share: topic.mentions / total,
  }]));
}

function rankTopics(rows, baseline, comparable) {
  const stats = topicStats(rows);
  const prior = comparable ? topicStats(baseline) : new Map();
  const weights = { voices: 0.3, frequency: 0.25, growth: 0.2, spread: 0.15, engagement: 0.1 };
  const maxima = {};
  for (const [key, topic] of stats) {
    topic.trend = null;
    topic.growth = 0;
    const before = prior.get(key);
    if (before && before.voices >= 2 && topic.voices >= 2) {
      const change = topic.share - before.share;
      topic.growth = Math.max(0, change);
      topic.trend = Math.abs(change) < 0.02 ? "steady"
        : topic.share >= 1.25 * before.share ? "up" : topic.share <= 0.8 * before.share ? "down" : "steady";
    }
    for (const field of Object.keys(weights)) maxima[field] = Math.max(maxima[field] ?? 0, topic[field]);
  }
  for (const topic of stats.values()) {
    topic.score = Object.entries(weights).reduce((sum, [field, weight]) =>
      sum + (maxima[field] ? weight * topic[field] / maxima[field] : 0), 0);
  }
  return [...stats.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "en"))
    .slice(0, 5).map(({ name, trend }) => ({ name, trend }));
}

const daysObserved = rows => new Set(rows.map(row => row.day)).size;

export function aggregateSentiment(input) {
  if (!validDate(input?.end) || !Array.isArray(input.items)
    || (input.partial != null && typeof input.partial !== "boolean")) throw new Error("Invalid reporting window.");
  const { end } = input;
  // Prefer the strongest evidence when one post or talking point appears repeatedly.
  const items = input.items.map(normalize).sort((a, b) => b.weight - a.weight || b.engagement - a.engagement
    || a.id.localeCompare(b.id, "en"));
  const weekStart = shift(end, -6);
  const dayRows = select(items, end, end);
  const weekRows = select(items, weekStart, end);
  const gaps = [...new Set((input.gaps ?? []).map(g => typeof g === "string" && Object.hasOwn(coverageLabels, g) ? g : "partial"))];
  const partial = gaps.length > 0 || Boolean(input.partial) || daysObserved(weekRows) < 7
    || sources.some(source => !dayRows.some(row => row.source === source));
  function summarize(rows, start, note) {
    const prior = select(items, shift(start, -7), shift(start, -1));
    const comparable = !partial && daysObserved(prior) === 7 && rows.length >= 10 && prior.length >= 10
      && sources.every(source => prior.some(row => row.source === source));
    return {
      start, end, days: daysObserved(rows), sources: sources.filter(source => rows.some(row => row.source === source)),
      sample: rows.length, topics: rankTopics(rows, prior, comparable),
      mood: percentages(distribution(rows)), market: tone(distribution(rows, "market")),
      ecosystem: tone(distribution(rows, "ecosystem")), note: publicText(note ?? "", 320),
    };
  }
  return { end, partial, gaps, today: summarize(dayRows, end, input.notes?.today),
    week: summarize(weekRows, weekStart, input.notes?.week) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const input = JSON.parse(await readFile(process.argv[2], "utf8"));
    console.log(JSON.stringify(aggregateSentiment(input), null, 2));
  } catch (error) {
    // JSON parser errors can include snippets of the private input.
    console.error(error instanceof SyntaxError || error.code ? "Cannot read private sentiment input." : error.message);
    process.exitCode = 1;
  }
}
