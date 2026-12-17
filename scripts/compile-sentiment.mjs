import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { aggregateSentiment } from "./community-sentiment.mjs";
import { isCommunitySentiment } from "../lib/community-sentiment.ts";

// The model may review Grok tags or abstain. It never supplies a date, author,
// engagement, platform or sample size. Every input must have one decision.
export function compileSentiment(evidence, decisions) {
  if (!Array.isArray(evidence?.items) || !Array.isArray(decisions?.items)
      || !Array.isArray(evidence.gaps) || evidence.end !== decisions.end) throw Error("Wrong evidence or label window.");
  const byId = new Map(evidence.items.map(row => [row.id, row]));
  if (byId.size !== evidence.items.length) throw Error("Duplicate evidence ID.");
  const items = [];
  for (const choice of decisions.items) {
    const row = byId.get(choice?.id);
    if (!row || !byId.delete(row.id)) throw Error("Unknown or repeated decision ID.");
    if (choice.skip === true) continue;
    let label = choice;
    if (choice.useGrok === true) {
      const g = row.xAnalysis;
      if (row.source !== "x" || !g) throw Error("Missing original Grok analysis.");
      label = { ...g, sentiment: g.sentiment === "mixed" ? null : g.sentiment,
        sentimentTarget: g.sentimentTarget === "both" ? "other" : g.sentimentTarget,
        confidence: { high: 1, medium: 0.75, low: 0.35 }[g.confidence] };
    }
    const headlineOnly = (row.source === "reddit" || row.source === "nervos-talk") && !row.context;
    items.push({
      id: row.id, day: row.day, source: row.source, author: row.author, engagement: row.engagement,
      topics: label.topics, sentiment: headlineOnly ? null : label.sentiment,
      sentimentTarget: label.sentimentTarget, confidence: label.confidence,
      emotion: label.emotion, isPromotion: label.isPromotion, duplicateGroup: choice.duplicateGroup,
    });
  }
  if (byId.size) throw Error("Review all inputs, including low-engagement posts, before publishing.");
  const gaps = [...evidence.gaps];
  if (evidence.end < "2026-12-24" && items.some(i => i.source === "x" && i.day < "2026-12-18")) gaps.push("x:legacy");
  const result = aggregateSentiment({ end: evidence.end, items, gaps, partial: evidence.partial, notes: decisions.notes });
  if (!isCommunitySentiment(result, evidence.end)) throw Error("Refusing invalid public aggregates.");
  return result;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [source, decisions] = await Promise.all(process.argv.slice(2, 4).map(async path => JSON.parse(await readFile(path, "utf8"))));
    console.log(JSON.stringify(compileSentiment(source, decisions), null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError || error.code ? "Unable to read private input." : error.message);
    process.exitCode = 1;
  }
}
