import { formatBriefingDate } from "../lib/daily-briefing-date";
import { siteOrigin } from "../lib/site-origins";

export const shareTitles = {
  overview: "Analysis",
  activity: "Discussion Activity",
  snapshot: "Community Mood & Hot Topics",
  telegram: "Telegram Participation",
  projects: "Project Spotlight",
  developers: "Developer Momentum",
  price: "Price & Sentiment",
} as const;

export type ShareTarget = keyof typeof shareTitles;
export type ShareField = "date" | "sources" | "telegramDate" | "priceDate" | "developerDate"
  | "coverageDate" | "forumFilter" | "watchFilter";

export function shareSnapshot(target: ShareTarget, start: string, end: string, fields: Partial<Record<ShareField, string>>) {
  let selected = end;
  if (target === "overview" || target === "activity" || target === "snapshot") selected = fields.date || end;
  if (target === "price") selected = fields.priceDate || end;
  if (target === "telegram") selected = fields.telegramDate || end;
  if (target === "developers") selected = fields.developerDate || end;
  return { target, start, end, selected, fields };
}

export type ShareSnapshot = ReturnType<typeof shareSnapshot>;

export function shareDetails({ target, fields, start, end, selected }: ShareSnapshot) {
  const title = shareTitles[target];
  const label = target === "projects" ? formatBriefingDate(start) + " – " + formatBriefingDate(end)
    : (target === "developers" ? "30 days to " : "") + formatBriefingDate(selected);
  const url = new URL("/", siteOrigin);
  const params = url.searchParams;
  params.set("view", "analysis");
  if (target === "activity" || target === "overview" || target === "snapshot") params.set("date", selected);
  if (target === "price") params.set("priceDate", selected);
  if (target === "telegram") params.set("telegramDate", selected);
  if ((target === "activity" || target === "overview") && fields.sources) params.set("sources", fields.sources);
  if (target === "overview") {
    if (fields.priceDate && fields.priceDate !== end) params.set("priceDate", fields.priceDate);
    if (fields.telegramDate && fields.telegramDate !== end) params.set("telegramDate", fields.telegramDate);
    if (fields.coverageDate) params.set("coverageDate", fields.coverageDate);
    if (fields.forumFilter) params.set("forumFilter", fields.forumFilter);
    if (fields.watchFilter && fields.watchFilter !== "all") params.set("watchFilter", fields.watchFilter);
  } else url.hash = "analysis-" + target;
  const text = "Nervos Lens · " + title + " · " + label + " UTC";
  return {
    x: "https://x.com/intent/tweet?" + new URLSearchParams({ text, url: url.href }),
    filename: "Nervos-Lens-" + title.replace(/ & /g, "-").replaceAll(" ", "-") + "-" + selected + ".jpg",
    label, title,
  };
}
