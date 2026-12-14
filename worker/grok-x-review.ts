import type { Topic } from "../lib/briefing";
import { GrokXValidationError, maximumPosts, prepareGrokXIntake } from "../lib/grok-x-intake";

const draftPrefix = "grok-x/drafts/";
const maximumDraftBytes = 8 * 1024 * 1024;
const maximumReviewBytes = 64 * 1024;
const postsPerStatement = 100;
const draftsPerPage = 100;

type DraftKey = { day: string; digest: string };
type Decision = DraftKey & {
  reviewed_at: string;
  received_count: number;
  approved_count: number;
  selected_post_ids: string;
};
type DecisionSummary = Omit<Decision, "selected_post_ids">;
type DraftSummary = DraftKey & {
  receivedAt: string;
  receivedCount: number | null;
  status: "pending" | "reviewed";
  reviewedAt: string | null;
  approvedCount: number | null;
};

class ReviewError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function json(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: { "Cache-Control": "no-store" } });
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function isDraftKey(day: unknown, digest: unknown): boolean {
  return typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
    && typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest);
}

function reviewer(request: Request, url: URL, env: Cloudflare.Env, allowLocalReviewer: boolean) {
  const id = request.headers.get("oai-authenticated-user-id")?.trim();
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLowerCase();
  if (!id || !email) return { status: 401 } as const;

  if (id === "local_seedy" || email === "seedy@sites.test") {
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (allowLocalReviewer && local && id === "local_seedy" && email === "seedy@sites.test") {
      return { id } as const;
    }
    return { status: 403 } as const;
  }

  if (email === env.X_REVIEWER_EMAIL?.trim().toLowerCase()) return { id } as const;
  return { status: 403 } as const;
}

async function readReviewBody(request: Request): Promise<unknown> {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new ReviewError(415, "审核请求需要 JSON 格式。");
  }
  if (!request.body) throw new ReviewError(400, "缺少审核请求内容。");
  if (Number(request.headers.get("Content-Length")) > maximumReviewBytes) {
    throw new ReviewError(413, "审核请求体过大。");
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maximumReviewBytes) throw new ReviewError(413, "审核请求体过大。");
      body += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    throw new ReviewError(400, "审核请求不是有效的 JSON。");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function parseDecision(input: unknown): DraftKey & { selectedPostIds: string[] } {
  const report = asObject(input);
  if (!report || typeof report.day !== "string" || typeof report.digest !== "string" || !isDraftKey(report.day, report.digest)) {
    throw new ReviewError(400, "请提供有效的报告日期与摘要指纹。");
  }

  const ids = report.selectedPostIds;
  if (!Array.isArray(ids) || ids.length > maximumPosts || !ids.every((id) => typeof id === "string" && /^x:[1-9]\d{0,19}$/.test(id))) {
    throw new ReviewError(400, "请提供有效的 X 帖子 ID 列表。");
  }
  if (new Set(ids).size !== ids.length) throw new ReviewError(400, "审核选择含有重复帖子。");
  return { day: report.day, digest: report.digest, selectedPostIds: ids.slice().sort() };
}

function decisionQuery(db: D1Database, key: DraftKey) {
  return db.prepare(`
    SELECT day, digest, reviewed_at, received_count, approved_count, selected_post_ids
    FROM grok_x_reviews WHERE day = ? AND digest = ?
  `).bind(key.day, key.digest);
}

function draftSummary(key: DraftKey, receivedAt: string, decision: DecisionSummary | null): DraftSummary {
  return {
    ...key,
    receivedAt,
    receivedCount: decision?.received_count ?? null,
    status: decision ? "reviewed" : "pending",
    reviewedAt: decision?.reviewed_at ?? null,
    approvedCount: decision?.approved_count ?? null,
  };
}

async function listDrafts(db: D1Database, bucket: R2Bucket, cursor: string | null) {
  if (cursor !== null && (!cursor || cursor.length > 4096)) throw new ReviewError(400, "草稿列表分页参数无效。");
  const page = await bucket.list({ prefix: draftPrefix, limit: draftsPerPage, cursor: cursor ?? undefined });
  const entries = page.objects.flatMap((object) => {
    const [day, filename, extra] = object.key.slice(draftPrefix.length).split("/");
    const digest = filename?.endsWith(".json") ? filename.slice(0, -5) : "";
    if (extra !== undefined || !isDraftKey(day, digest)) return [];
    return [{ key: { day, digest }, receivedAt: object.uploaded.toISOString() }];
  });

  const result = await db.prepare(`
    SELECT r.day, r.digest, r.reviewed_at, r.received_count, r.approved_count
    FROM json_each(?) AS draft
    JOIN grok_x_reviews AS r
      ON r.day = json_extract(draft.value, '$.day') AND r.digest = json_extract(draft.value, '$.digest')
  `).bind(JSON.stringify(entries.map(({ key }) => key))).all<DecisionSummary>();
  const decisions = new Map(result.results.map((row) => [`${row.day}/${row.digest}`, row]));
  const drafts = entries.map(({ key, receivedAt }) =>
    draftSummary(key, receivedAt, decisions.get(`${key.day}/${key.digest}`) ?? null),
  ).sort((first, second) => second.receivedAt.localeCompare(first.receivedAt));

  return json({ drafts, cursor: page.truncated ? page.cursor : null });
}

async function readDraft(bucket: R2Bucket, key: DraftKey) {
  const object = await bucket.get(`${draftPrefix}${key.day}/${key.digest}.json`);
  if (!object) throw new ReviewError(404, "未找到这份 X 草稿。");
  if (object.size > maximumDraftBytes) throw new ReviewError(422, "X 草稿超出可审核大小。");

  try {
    const draft = asObject(await object.json());
    if (!draft || draft.day !== key.day || draft.digest !== key.digest || typeof draft.receivedAt !== "string") {
      throw new ReviewError(422, "无法核对 X 草稿的记录信息。");
    }
    const receivedAt = new Date(draft.receivedAt);
    if (!Number.isFinite(receivedAt.valueOf())) throw new ReviewError(422, "X 草稿接收时间无效。");
    const { snapshot, receipt } = await prepareGrokXIntake(draft, receivedAt);
    if (receipt.digest !== key.digest || receipt.receivedCount !== draft.receivedCount) {
      throw new ReviewError(422, "X 草稿内容与接收回执不一致。");
    }

    return { receivedAt: snapshot.asOf, receivedCount: receipt.receivedCount, posts: snapshot.items };
  } catch (error) {
    if (error instanceof ReviewError) throw error;
    if (error instanceof SyntaxError || error instanceof GrokXValidationError) {
      throw new ReviewError(422, "无法读取这份 X 草稿的内容。");
    }
    throw error;
  }
}

async function draftDetail(db: D1Database, bucket: R2Bucket, key: DraftKey) {
  const [draft, decision] = await Promise.all([readDraft(bucket, key), decisionQuery(db, key).first<Decision>()]);
  return json({
    draft: {
      ...draftSummary(key, draft.receivedAt, decision),
      receivedCount: draft.receivedCount,
      posts: draft.posts,
      selectedPostIds: decision ? JSON.parse(decision.selected_post_ids) : [],
    },
  });
}

function decisionResponse(decision: Decision, selection: string) {
  if (decision.selected_post_ids !== selection) {
    throw new ReviewError(409, "这份草稿已按另一组帖子完成审核，请重新读取审核结果。");
  }
  return json({
    day: decision.day,
    digest: decision.digest,
    reviewedAt: decision.reviewed_at,
    approvedCount: decision.approved_count,
  });
}

async function approveDraft(db: D1Database, bucket: R2Bucket, request: Request, reviewerId: string) {
  const { day, digest, selectedPostIds } = parseDecision(await readReviewBody(request));
  const key = { day, digest };
  const selectedIds = JSON.stringify(selectedPostIds);
  const existing = await decisionQuery(db, key).first<Decision>();
  if (existing) return decisionResponse(existing, selectedIds);

  const draft = await readDraft(bucket, key);
  const requestedIds = new Set(selectedPostIds);
  const selected = draft.posts.filter(({ id }) => requestedIds.has(id));
  if (selected.length !== selectedPostIds.length) throw new ReviewError(400, "所选帖子不属于这份 X 草稿。");

  const reviewedAt = new Date().toISOString();
  const decisionId = globalThis.crypto.randomUUID();
  const statements = [db.prepare(`
    INSERT INTO grok_x_reviews (day, digest, decision_id, reviewed_at, reviewer_id, received_count, approved_count, selected_post_ids)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (day, digest) DO NOTHING
  `).bind(day, digest, decisionId, reviewedAt, reviewerId, draft.receivedCount, selected.length, selectedIds)];

  // Only the transaction whose decision was inserted can write public posts.
  const publish = db.prepare(`
    INSERT INTO grok_x_published_posts (post_id, report_day, report_digest, published_at, approved_at, payload)
    SELECT json_extract(post.value, '$.id'), r.day, r.digest, json_extract(post.value, '$.publishedAt'), r.reviewed_at, post.value
    FROM grok_x_reviews AS r CROSS JOIN json_each(?) AS post
    WHERE r.day = ? AND r.digest = ? AND r.decision_id = ?
    ON CONFLICT (post_id) DO UPDATE SET
      report_day = excluded.report_day, report_digest = excluded.report_digest,
      published_at = excluded.published_at, approved_at = excluded.approved_at, payload = excluded.payload
    WHERE excluded.approved_at >= grok_x_published_posts.approved_at
  `);
  for (let offset = 0; offset < selected.length; offset += postsPerStatement) {
    const chunk = selected.slice(offset, offset + postsPerStatement);
    statements.push(publish.bind(JSON.stringify(chunk), day, digest, decisionId));
  }

  statements.push(decisionQuery(db, key));
  const results = await db.batch<Decision>(statements);
  const decision = results.at(-1)?.results[0];
  if (!decision) throw new Error("X review decision missing after database transaction");
  return decisionResponse(decision, selectedIds);
}

export async function grokXReview(request: Request, env: Cloudflare.Env, allowLocalReviewer: boolean) {
  const url = new URL(request.url);
  const auth = reviewer(request, url, env, allowLocalReviewer);
  if (request.method === "GET" && url.searchParams.get("access") === "1") return json({ canReview: "id" in auth });
  if ("status" in auth) {
    return json({ error: auth.status === 401 ? "请先登录。" : "此账号没有 X 草稿审核权限。" }, auth.status);
  }

  if (request.method !== "GET" && request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  }
  if (request.method === "POST" && request.headers.get("Origin") !== url.origin) {
    return json({ error: "审核操作须从本站发起。" }, 403);
  }
  if (!env.DB || !env.BUCKET) return json({ error: "X 审核存储暂不可用。" }, 503);

  try {
    if (request.method === "POST") return await approveDraft(env.DB, env.BUCKET, request, auth.id);
    const day = url.searchParams.get("day");
    const digest = url.searchParams.get("digest");
    if (day === null && digest === null) return await listDrafts(env.DB, env.BUCKET, url.searchParams.get("cursor"));
    if (day === null || digest === null || !isDraftKey(day, digest)) {
      return json({ error: "请提供有效的报告日期与摘要指纹。" }, 400);
    }
    return await draftDetail(env.DB, env.BUCKET, { day, digest });
  } catch (error) {
    if (error instanceof ReviewError) return json({ error: error.message }, error.status);
    return json({ error: "暂时无法读取或保存 X 审核结果。" }, 503);
  }
}

export async function grokXPublished(request: Request, env: Cloudflare.Env) {
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (!env.DB) return json({ error: "已审核的 X 数据暂不可用。" }, 503);

  try {
    const result = await env.DB.prepare(`
      SELECT payload, (SELECT MAX(approved_at) FROM grok_x_published_posts) AS latest_approval
      FROM grok_x_published_posts ORDER BY published_at DESC, post_id DESC LIMIT ?
    `).bind(maximumPosts + 1).all<{ payload: string; latest_approval: string }>();
    const asOf = result.results[0]?.latest_approval ?? null;
    const items: Topic[] = result.results.slice(0, maximumPosts).map((row) => JSON.parse(row.payload));
    return json({
      asOf,
      sources: asOf ? [{
        id: "x",
        label: "X",
        status: "active",
        lastSuccessAt: asOf,
        description: "经人工审核发布的 X 讨论。",
      }] : [],
      items,
      hasMore: result.results.length > maximumPosts,
    });
  } catch {
    return json({ error: "暂时无法读取已审核的 X 数据。" }, 503);
  }
}
