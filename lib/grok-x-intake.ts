import settings from "./grok-x-settings.json";

export type GrokXReceipt = {
  day: string;
  receivedCount: number;
  digest: string;
};

const metricNames = ["viewCount", "replyCount", "likeCount"] as const;
type MetricName = typeof metricNames[number];

type GrokXReportPost = Partial<Record<MetricName, number | null>> & {
  title: string;
  url: string;
  publishedAt: string;
};

type NormalizedGrokXPost = {
  id: string;
  author: string;
  post: GrokXReportPost;
};

type GrokXPost = GrokXReportPost & {
  id: string;
  source: "x";
  author: string;
  updatedAt: string;
  replyCount: number | null;
};

export type GrokXSnapshot = {
  day: string;
  asOf: string;
  sources: {
    id: "x";
    label: "X";
    status: "pilot";
    lastSuccessAt: string;
    description: string;
  }[];
  items: GrokXPost[];
};

export class GrokXValidationError extends Error {
  name = "GrokXValidationError";
}

export const maximumPosts = settings.maxPosts;
const maximumTitleLength = 500;
const dayMilliseconds = 24 * 60 * 60 * 1000;
const chinaOffsetMilliseconds = 8 * 60 * 60 * 1000;
const postUrl = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})\/status\/([1-9]\d{0,19})(?:\?[^#]*)?(?:#.*)?$/;
const zonedTimestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function beijingDayStart(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const start = Date.parse(`${value}T00:00:00+08:00`);
  if (!Number.isFinite(start)) return null;
  const normalized = new Date(start + chinaOffsetMilliseconds).toISOString().slice(0, 10);
  return normalized === value ? start : null;
}

function normalizePost(value: unknown, row: number, start: number): NormalizedGrokXPost {
  if (!isRecord(value)) throw new GrokXValidationError(`第 ${row} 条需要帖子对象`);

  const rawUrl = typeof value.url === "string" ? value.url : "";
  const timestamp = typeof value.publishedAt === "string" ? value.publishedAt : "";
  const title = typeof value.title === "string" ? value.title.trim().normalize("NFC") : "";
  const urlMatch = postUrl.exec(rawUrl);
  if (!urlMatch) throw new GrokXValidationError(`第 ${row} 条需要 X 原帖链接`);
  if (!title || title.length > maximumTitleLength) {
    throw new GrokXValidationError(`第 ${row} 条需要不超过 ${maximumTitleLength} 字符的概述`);
  }

  const stampMatch = zonedTimestamp.exec(timestamp);
  const time = stampMatch && beijingDayStart(stampMatch[1]) !== null ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(time) || time < start || time >= start + dayMilliseconds) {
    throw new GrokXValidationError(`第 ${row} 条需要报告日期内包含时区的发布时间`);
  }

  const author = urlMatch[1].toLowerCase();
  const statusId = urlMatch[2];
  const post: GrokXReportPost = {
    url: `https://x.com/${author}/status/${statusId}`,
    publishedAt: new Date(time).toISOString(),
    title,
  };
  for (const name of metricNames) {
    const metric = value[name];
    if (metric === undefined) continue;
    if (metric !== null && (typeof metric !== "number" || !Number.isSafeInteger(metric) || metric < 0)) {
      throw new GrokXValidationError(`第 ${row} 条的 ${name} 需要非负安全整数或 null`);
    }
    post[name] = metric;
  }

  return { id: `x:${statusId}`, author, post };
}

function compareIds(first: NormalizedGrokXPost, second: NormalizedGrokXPost): number {
  if (first.id === second.id) return 0;
  return first.id < second.id ? -1 : 1;
}

export async function prepareGrokXIntake(
  report: unknown,
  receivedAt: Date = new Date(),
): Promise<{ snapshot: GrokXSnapshot; receipt: GrokXReceipt; reportPosts: GrokXReportPost[] }> {
  if (!isRecord(report) || typeof report.day !== "string") {
    throw new GrokXValidationError("导入需要有效的北京时间日期（YYYY-MM-DD）");
  }

  const { day, posts } = report;
  const start = beijingDayStart(day);
  if (start === null) throw new GrokXValidationError("导入需要有效的北京时间日期（YYYY-MM-DD）");
  if (!Array.isArray(posts) || posts.length > maximumPosts) {
    throw new GrokXValidationError(`每份报告需要提供 posts 列表，最多 ${maximumPosts} 条`);
  }

  const items: NormalizedGrokXPost[] = [];
  const seen = new Map<string, number>();
  for (const [index, rawPost] of posts.entries()) {
    const row = index + 1;
    const item = normalizePost(rawPost, row, start);
    const previousRow = seen.get(item.id);
    if (previousRow !== undefined) {
      throw new GrokXValidationError(`第 ${row} 条与第 ${previousRow} 条是同一 X 帖子`);
    }
    seen.set(item.id, row);
    items.push(item);
  }

  const digestPosts = [...items].sort(compareIds).map(({ post }) => post);
  const normalizedReport = new TextEncoder().encode(JSON.stringify({ day, posts: digestPosts }));
  const hash = await globalThis.crypto.subtle.digest("SHA-256", normalizedReport);
  const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const asOf = receivedAt.toISOString();
  items.sort((first, second) => second.post.publishedAt.localeCompare(first.post.publishedAt) || compareIds(first, second));
  return {
    receipt: { day, receivedCount: items.length, digest },
    reportPosts: items.map(({ post }) => post),
    snapshot: {
      day,
      asOf,
      sources: [{
        id: "x",
        label: "X",
        status: "pilot",
        lastSuccessAt: asOf,
        description: `${day}（北京时间）· Grok 报告草稿，待核对原帖。`,
      }],
      items: items.map(({ id, author, post }) => ({
        ...post,
        id,
        source: "x",
        author,
        updatedAt: post.publishedAt,
        replyCount: post.replyCount ?? null,
      })),
    },
  };
}
