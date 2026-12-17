import { coverageLabels, platformNames } from "./community-sentiment";
import { topicCountFormat } from "./briefing";
import { digestTitle, editionFigures, telegramSummaryTitle } from "./edition";
import { editionArtworkPath } from "./edition-artwork";
import { siteOrigin } from "./site-origins";
import { briefingReportingDay, formatBriefingDate } from "./daily-briefing-date";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import { redditDiscussionUrl } from "./discussion-summary-sources";
import { briefingHighlightGroups, formatSummaryGeneratedTime, getTodayContent } from "./today-content";

const xHosts = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);

function text(value: string): string {
  return value.replace(/\s+/g, " ").trim()
    .replace(/[\\`*_\[\]{}<>#+!|~&@]/g, "\\$&")
    .replace(/^[-=]/, "\\$&")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/\b(https?|ftp):/gi, "$1\\:")
    .replace(/\bwww\./gi, (prefix) => `${prefix.slice(0, -1)}\\.`);
}

function sourceLink(value: string): string | null {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
  const originalTopic = /^\/t\/(?:[^/]+\/)?[1-9]\d{0,15}(?:\/[1-9]\d*)?\/?$/;
  const originalPost = /^\/[a-z0-9_]{1,15}\/status\/[1-9]\d{0,19}\/?$/i;
  const label = url.hostname === "talk.nervos.org" && originalTopic.test(url.pathname) ? "Nervos Talk"
    : redditDiscussionUrl.test(url.href) ? "Reddit" : xHosts.has(url.hostname) && originalPost.test(url.pathname) ? "X" : null;
  if (!label) return null;

  return `[${label}](<${url.href}>)`;
}

function highlightLine(highlight: PublishedDiscussionSummary["highlights"][number]): string {
  const links = highlight.urls.map(sourceLink).filter(Boolean);
  return `- ${text(highlight.detail)}${links.length ? ` ${links.join(" · ")}` : ""}`;
}

export function dailyBriefingMarkdown(issue: PublishedDiscussionSummary): string {
  const reportingDay = briefingReportingDay(issue);
  const date = formatBriefingDate(reportingDay);
  const { telegram } = getTodayContent(issue, reportingDay);
  const lines = [
    `# ${date} Daily Briefing`, "",
    `Reporting window (UTC): ${date}`, "",
    `Generated (UTC): ${formatSummaryGeneratedTime(issue.generatedAt)}`, "",
    editionFigures(reportingDay).map(({ label, value, source }) => `[${label} ${value}](${source})`).join(" ✦ "),
    ...(issue.cover ? ["", `![${text(issue.cover.alt)}](${siteOrigin}${editionArtworkPath(issue.windowStart)})`] : []),
  ];
  if (issue.sentiment) {
    const { today, week, gaps, partial } = issue.sentiment;
    lines.push("", "## Community Sentiment", "");
    for (const [label, w] of [["Today", today], ["Past 7 days", week]] as const) {
      const dates = w.start === w.end ? w.end : w.start + " – " + w.end;
      const sources = w.sources.map(s => platformNames[s]).join(" · ");
      lines.push(`### ${label} · ${dates} UTC`, "",
        `${w.sample} ${w.sample === 1 ? "item" : "items"} · ${w.days} ${w.days === 1 ? "day" : "days"} · ${sources}${partial ? " · Partial coverage" : ""}`, "",
        "#### Hot Topics", "",
        ...w.topics.map(({ name, trend }, idx) => `${idx + 1}. ${text(name)}${trend ? " (" + trend + ")" : ""}`),
        ...(w.topics.length ? [] : ["Insufficient topic data."]), "",
        "#### Community Mood", "", w.mood
          ? `Positive ${w.mood.positive}% · Neutral ${w.mood.neutral}% · Negative ${w.mood.negative}%`
          : "Insufficient evidence for a mood estimate.", "",
        `Market · ${w.market} / Ecosystem · ${w.ecosystem}`, "", text(w.note), "");
    }
    lines.push("AI estimates use weighted discussions. Repeated opinions and promotions receive less weight.",
      ...gaps.map(s => coverageLabels[s]));
  }
  lines.push("", `## ${digestTitle}`);

  const groups = briefingHighlightGroups(issue);
  if (groups.length > 0) {
    for (const { category, highlights } of groups) {
      lines.push("", `### ${text(category)}`, "", ...highlights.map(highlightLine));
    }
  } else if (issue.highlights.length > 0) {
    lines.push("", ...issue.highlights.map(highlightLine));
  } else {
    lines.push("", "No highlights for this reporting window.");
  }

  if (telegram) {
    lines.push("", `## ${telegramSummaryTitle}`, "", `### ${formatBriefingDate(telegram.date)}`, "",
      `- Messages: ${topicCountFormat.format(telegram.messageCount)}`,
      `- Distinct users: ${topicCountFormat.format(telegram.participantCount)}`);
    for (const paragraph of telegram.paragraphs) lines.push("", text(paragraph));
  }
  return `${lines.join("\n")}\n`;
}
