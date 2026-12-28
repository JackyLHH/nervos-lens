// Daily Codex review. Inputs and candidate decisions stay in the private work directory.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import registry from "../data/project-registry.json" with { type: "json" };
import { telegramDailySummaries } from "../data/telegram-daily-summaries.ts";
import { namedProjects, projectNames } from "../lib/project-spotlight.ts";
import { serializeRegistry, validateAppend, validateRegistry } from "./project-registry.mjs";

const publicFeeds = {
  x: "x.com", "nervos-talk": "talk.nervos.org", reddit: "www.reddit.com",
};
const read = async path => JSON.parse(await readFile(path, "utf8"));

export function discoveryReview(day, input, news = [], summaries = telegramDailySummaries) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || input.end !== day || !Array.isArray(input.items)) {
    throw Error("Use the frozen sentiment input for this UTC reporting day.");
  }
  const records = [];
  const add = (source, text, url) => {
    if (typeof text === "string" && text.trim()) records.push({ source, text, url, known: [...namedProjects(text)] });
  };
  // Scan all the day's public evidence, including replies to older topics.
  // A known name does not rule out a second, new project in the same post.
  for (const item of input.items) {
    if (item.day !== day || !Object.hasOwn(publicFeeds, item.source)) continue;
    if (!item.url?.startsWith("https://" + publicFeeds[item.source] + "/")) continue;
    add(item.source, [item.context, item.text].filter(Boolean).join("\n"), item.url);
  }
  // Never use raw Telegram messages, senders, identifiers or private links.
  const telegram = summaries.find(summary => summary.date === day);
  for (const text of telegram?.paragraphs ?? []) add("telegram", text);
  const repos = new Set();
  for (const item of news) {
    const repo = item?.name ?? item?.repo;
    if (typeof repo !== "string" || !/^[\w-]+\/[\w-][\w.-]*$/.test(repo) || repos.has(repo.toLowerCase())) continue;
    repos.add(repo.toLowerCase());
    const description = item.desc ?? item.description;
    add("pulse", repo + (typeof description === "string" ? " " + description.slice(0, 280) : ""), "https://github.com/" + repo);
  }
  return { day, projectNames, hasTelegramSummary: !!telegram, records };
}

export function appendDiscoveries(base, day, decisions) {
  if (!Array.isArray(decisions)) throw Error("Expected an array of verified projects.");
  if (!decisions.length) return base;
  const additions = decisions.map(row => {
    if (Object.hasOwn(row, "day")) throw Error("The reporting day is supplied separately.");
    return { day, ...row };
  });
  const next = { seed: base.seed, entries: [...base.entries, ...additions] };
  validateAppend(base, next, day);
  return next;
}

async function pulseNews() {
  try {
    const response = await fetch("https://pulse.lusocryptolabs.com/api/state", {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const { news } = await response.json();
      if (Array.isArray(news)) return news;
    }
  } catch { /* optional extra leads, never a publication dependency */ }
  console.error("CKB Pulse unavailable. Continue with the frozen discussion sources.");
  return [];
}

async function main([command, day, path, pulse]) {
  validateRegistry(registry);
  if (command === "--review" && path) {
    const news = !pulse ? [] : pulse === "--pulse" ? await pulseNews() : (await read(pulse)).news;
    const review = discoveryReview(day, await read(path), news);
    process.stdout.write(JSON.stringify(review, null, 2) + "\n");
  } else if (command === "--append" && path && !pulse) {
    process.stdout.write(serializeRegistry(appendDiscoveries(registry, day, await read(path))));
  } else throw Error("Use --review YYYY-MM-DD input.json [--pulse|pulse.json] or --append YYYY-MM-DD verified.json");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2));
}
