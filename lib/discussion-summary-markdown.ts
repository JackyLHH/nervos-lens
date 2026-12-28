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

export function dailyBriefingMarkdown(issue: PublishedDiscussionSummary, home = false): string {
  const reportingDay = briefingReportingDay(issue);
  const date = formatBriefingDate(reportingDay);
  const { telegram } = getTodayContent(issue, home ? undefined : reportingDay);
  const lines = [
    `# ${date} Daily Briefing`, "",
    `Reporting window (UTC): ${date}`, "",
    `Generated (UTC): ${formatSummaryGeneratedTime(issue.generatedAt)}`, "",
    editionFigures(reportingDay).map(({ label, value, source, change }) => {
      const marker = change?.direction === "up" ? "▲ " : change?.direction === "down" ? "▼ " : "";
      const comparison = value === "—" ? "" : ` ${marker}${change?.amount ?? "—"}`;
      return `[${label} ${value}${comparison}](${source})`;
    }).join(" ✦ "),
    ...(issue.cover ? ["", `![${text(issue.cover.alt)}](${siteOrigin}${editionArtworkPath(issue.windowStart)})`] : []),
  ];
  if (issue.sentiment) {
    const { today, week } = issue.sentiment;
    lines.push("", "## Community Sentiment", "");
    for (const [label, w] of [["Today", today], ["Past 7 days", week]] as const) {
      lines.push(`### Hot Topics · ${label}`, "",
        ...w.topics.map(({ name, trend }, idx) => `${idx + 1}. ${text(name)}${trend ? " (" + trend + ")" : ""}`),
        ...(w.topics.length ? [] : ["Insufficient topic data."]), "",
        "#### Community Mood", "", w.mood
          ? `Positive ${w.mood.positive}% · Neutral ${w.mood.neutral}% · Negative ${w.mood.negative}%`
          : "Insufficient evidence for a mood estimate.", "");
    }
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

  const board = issue.developerActivity;
  if (board !== undefined) {
    const pulse = "https://pulse.lusocryptolabs.com/";
    lines.push("", "## Developer Activity", "", `Source: [CKB Pulse](${pulse}digest?p=day&lang=en)`);
    if (board) {
      const project = ({ repo, organisation }: typeof board.day.projects[number]) => {
        const [owner, name] = repo.split("/");
        const label = organisation ? text(organisation) : "@" + text(owner);
        return `[${text(name)}](${pulse}?repo=${encodeURIComponent(repo)}&lang=en) · ${label}`;
      };
      lines.push("", "### Most active projects · Past 24 hours", "",
        ...board.day.projects.map((item, i) => `${i + 1}. ${project(item)}`),
        "", "### Most active people · Past 24 hours", "",
        ...board.day.people.map((login, i) => `${i + 1}. [@${login}](${pulse}?person=${login}&lang=en)`));
      if (board.news.length) lines.push("", "### New projects", "",
        ...board.news.map(item => `- ${project(item)}${item.description ? " — " + text(item.description) : ""}`));
    } else {
      lines.push("", "Rankings were unavailable for this edition.");
    }
  }

  if (telegram) {
    lines.push("", `## ${telegramSummaryTitle}`, "", `### ${formatBriefingDate(telegram.date)}`, "",
      `- Messages: ${topicCountFormat.format(telegram.messageCount)}`,
      `- Distinct users: ${topicCountFormat.format(telegram.participantCount)}`);
    lines.push("", ...telegram.paragraphs.map(paragraph => `- ${text(paragraph)}`));
  }
  return `${lines.join("\n")}\n`;
}
