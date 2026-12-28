import { renderToStaticMarkup } from "react-dom/server";
import { WeeklyOverview } from "../app/weekly";
import { weeklyFilesFor, weeklyReader, type WeeklyRecord, type WeeklyEditorial } from "../lib/weekly";
import { editionFigures } from "../lib/edition";
import { weeklyDeveloperActivity } from "../lib/developer-activity";
import { discussionContext } from "../lib/discussion-notes";
import { readDiscussionSummaryArchive } from "../lib/discussion-summary";
import { previousMarketDay } from "../lib/market-change";
import archive from "../data/discussion-summary.json";
import { briefingHighlightGroups, formatSummaryGeneratedTime, telegramSummaries } from "../lib/today-content";
import type { DigestLayout } from "../lib/digest-layout";
import { siteOrigin } from "../lib/site-origins";

type Entry = { detail: string; urls: string[]; sourceLabels?: string[] };
function story({ detail, urls, sourceLabels }: Entry) {
  const links = urls.map((url, index) => {
    const host = new URL(url).hostname;
    const label = host === "talk.nervos.org" ? "Nervos Talk" : host.endsWith("reddit.com") ? "Reddit" : "X";
    const text = sourceLabels?.[index] ?? (label + (urls.length > 1 ? " " + (index + 1) : ""));
    return "[" + text + "](" + url + ")";
  });
  return detail + " " + links.join(" · ");
}
const list = (rows: Entry[]) => rows.map(row => "- " + story(row)).join("\n");

function activityMarkdown({ week, news, source, asOf }: WeeklyRecord["developerActivity"]) {
  const link = (kind: "repo" | "person", value: string) =>
    "https://pulse.lusocryptolabs.com/?" + kind + "=" + encodeURIComponent(value) + "&lang=en";
  const repoLink = (repo: string) => "[" + repo + "](" + link("repo", repo) + ")";
  return [
    "## Developer Activity",
    "Past 7 days · As of " + formatSummaryGeneratedTime(asOf) + " UTC · Source [CKB Pulse](" + source + ")",
    "### Most active projects",
    week.projects.map(({ repo }, i) => (i + 1) + ". " + repoLink(repo)).join("\n"),
    "### Most active people",
    week.people.map((name, i) => (i + 1) + ". [@" + name + "](" + link("person", name) + ")").join("\n"),
    ...(news.length ? ["### New projects · 14-day list", news.map(({ repo }) =>
      "- " + repoLink(repo)).join("\n")] : []),
  ];
}

export function markdown(weekly: ReturnType<typeof weeklyReader>, layout: DigestLayout) {
  const { lead, start, end, sentiment, participants, dateline } = weekly;
  const mood = sentiment.mood!;
  const groups = briefingHighlightGroups(weekly);
  const market = weekly.marketFigures.map(({ label, value, change, source }) => {
    const sign = change?.direction === "down" ? "▼ " : change?.direction === "up" ? "▲ " : "";
    return "- [" + label + "](" + source + ") " + value + " " + sign + (change?.amount ?? "—");
  });
  return [
    "# Nervos Weekly · " + dateline.period,
    "Reporting window (UTC) · " + start + " to " + end + " inclusive",
    "Generated (UTC) · " + formatSummaryGeneratedTime(weekly.generatedAt),
    "### Sunday figures · vs. " + dateline.comparisonDay, market.join("\n"),
    "## " + lead.headline, story(lead),
    "## Community Sentiment",
    "**Hot Topics** · " + sentiment.topics.map(t => t.name).join(" · "),
    "**Community Mood** · Positive " + mood.positive + "% · Neutral " + mood.neutral + "% · Negative " + mood.negative + "%",
    "## Ecosystem Digest",
    ...layout.columns.flat().map(i => "### " + groups[i].category + "\n\n" + list(groups[i].highlights)),
    "## Telegram Summary", weekly.messages + " messages · " + participants + " distinct users across three groups",
    weekly.telegram.map(line => "- " + line).join("\n"),
    ...activityMarkdown(weekly.activity),
    ...(weekly.weekAhead.items.length
      ? ["## The Week Ahead", list(weekly.weekAhead.items)] : []),
    "[Nervos Lens](" + siteOrigin + ")\n",
  ].join("\n\n");
}

export function weeklyEntry(editorial: WeeklyEditorial, metrics: WeeklyRecord["metrics"],
  pulse: Parameters<typeof weeklyDeveloperActivity>[0], frozen?: WeeklyRecord["marketFigures"]) {
  const files = weeklyFilesFor(editorial);
  const { start, end } = editorial;
  const context = discussionContext(readDiscussionSummaryArchive(archive), telegramSummaries, end);
  const topicDays = Object.fromEntries(metrics.sentiment.topics.map(({ name }) =>
    [name.toLowerCase(), context.forTopic(name, start)]));
  const snapshot = {
    publication: "Nervos Lens", edition: "Nervos Weekly", ...editorial, metrics,
    url: siteOrigin + files.permalink, artwork: siteOrigin + "/press/weekly-" + end + ".png",
    developerActivity: weeklyDeveloperActivity(pulse), topicDays,
    marketFigures: editionFigures(end, previousMarketDay(start)).map(row => {
      const saved = frozen?.find(candidate => candidate.label === row.label);
      if (!saved?.value || saved.value === "—") return row;
      // A new preview may fill a gap, but cannot revise an earlier observation.
      return { ...row, value: saved.value, change: saved.change ?? (row.value === saved.value ? row.change : null) };
    }),
    downloads: { pdf: siteOrigin + files.pdf, jpg: siteOrigin + files.jpg, markdown: siteOrigin + files.markdown },
  };
  const issue = weeklyReader({ ...snapshot, thumbnail: "" });
  return {
    files, snapshot, print: files.print, json: {}, width: 798,
    markup: (layout?: DigestLayout) => renderToStaticMarkup(<WeeklyOverview issue={issue} layout={layout} />),
    markdown: (layout: DigestLayout) => markdown(issue, layout),
  };
}
