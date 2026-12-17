import { formatBriefingDate } from "./daily-briefing-date";
import { discussionSummaryCategories } from "./discussion-summary-categories";
import type { PublishedDiscussionSummary } from "./discussion-summary";
import { redditDiscussionUrl } from "./discussion-summary-sources";

const xHosts = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);

function text(value: string): string {
  return value.replace(/\s+/g, " ").trim()
    .replace(/[\\`*_\[\]{}<>#+!|~&@]/g, "\\$&")
    .replace(/^[-=]/, "\\$&")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
    .replace(/\b(https?|ftp):/gi, "$1\\:")
    .replace(/\bwww\./gi, (prefix) => `${prefix.slice(0, -1)}\\.`);
}

function sourceLink(value: string, title?: string): string | null {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) return null;
  const originalTopic = /^\/t\/(?:[^/]+\/)?[1-9]\d{0,15}(?:\/[1-9]\d*)?\/?$/;
  const originalPost = /^\/[a-z0-9_]{1,15}\/status\/[1-9]\d{0,19}\/?$/i;
  const label = url.hostname === "talk.nervos.org" && originalTopic.test(url.pathname) ? "Nervos Talk"
    : redditDiscussionUrl.test(url.href) ? "Reddit" : xHosts.has(url.hostname) && originalPost.test(url.pathname) ? "X" : null;
  if (!label) return null;

  return `[${text(title ?? label)}](<${url.href}>)`;
}

function highlightLine(highlight: PublishedDiscussionSummary["highlights"][number]): string {
  const links = highlight.urls.map((url) => sourceLink(url)).filter(Boolean);
  return `- ${text(highlight.detail)}${links.length ? ` (${links.join(" · ")})` : ""}`;
}

export function discussionSummaryMarkdown(issue: PublishedDiscussionSummary): string {
  const day = issue.windowEnd.slice(0, 10);
  const startDate = formatBriefingDate(issue.windowStart.slice(0, 10));
  const lines = [
    `# ${formatBriefingDate(day)} Daily Briefing`, "", "## Discussion summary", "",
    `Reporting window (UTC): ${startDate}`,
  ];

  for (const category of discussionSummaryCategories) {
    const items = issue.highlights.filter((highlight) => highlight.category === category);
    if (items.length) lines.push("", `### ${text(category)}`, "", ...items.map(highlightLine));
  }
  const uncategorized = issue.highlights.filter(({ category }) => !category);
  if (uncategorized.length) lines.push("", ...uncategorized.map(highlightLine));
  if (!issue.highlights.length) lines.push("", "No highlights for this reporting window.");

  lines.push("", "## Worth Reading", "");
  if (issue.featuredDiscussions.length) {
    for (const topic of issue.featuredDiscussions) {
      lines.push(`- ${sourceLink(topic.url, topic.title) ?? text(topic.title)}`);
    }
  } else {
    lines.push("No discussions were selected for this issue.");
  }
  return `${lines.join("\n")}\n`;
}
