import { timingSafeEqual } from "node:crypto";
import { GrokXValidationError, maximumPosts, prepareGrokXIntake } from "../lib/grok-x-intake";

const toolName = "submit_nervos_x_report";
const versions = ["2025-03-26", "2025-06-18", "2025-11-25", "2026-07-28"];
const maximumBytes = 8 * 1024 * 1024;
const keyPrefix = "grok-x/drafts";

function publicCountSchema(description: string) {
  return { type: ["integer", "null"], minimum: 0, maximum: Number.MAX_SAFE_INTEGER, description };
}

const reportTool = {
  name: toolName,
  description: "Save one complete reviewed-format Nervos X search report as a private draft. Returns a delivery receipt with the date, number of stored posts, and SHA-256 digest.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["day", "expectedCount", "posts"],
    properties: {
      day: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Calendar date in Asia/Shanghai." },
      expectedCount: { type: "integer", minimum: 0, maximum: maximumPosts, description: "Count all qualifying posts before uploading. Must match the array length." },
      posts: {
        type: "array",
        maxItems: maximumPosts,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["url", "publishedAt", "title"],
          properties: {
            url: { type: "string", description: "Canonical https://x.com/author/status/id link." },
            publishedAt: { type: "string", description: "ISO 8601 publication timestamp including the time zone." },
            title: { type: "string", minLength: 1, maxLength: 500, description: "One-sentence Simplified Chinese summary." },
            viewCount: publicCountSchema("Observed public view count, or null when the exact count is unavailable."),
            replyCount: publicCountSchema("Observed public reply count, or null when the exact count is unavailable."),
            likeCount: publicCountSchema("Observed public like count, or null when the exact count is unavailable."),
          },
        },
      },
    },
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
};

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function acceptsKey(request: Request, header: string, secret: string | undefined) {
  const key = request.headers.get(header);
  if (!secret || !key || !/^[0-9a-f]{64}$/.test(key) || !/^[0-9a-f]{64}$/.test(secret)) return false;
  const encoder = new TextEncoder();
  return timingSafeEqual(encoder.encode(key), encoder.encode(secret));
}

type RpcId = string | number | null;

function rpc(id: RpcId, result: unknown) {
  return json({ jsonrpc: "2.0", id, result });
}

function rpcError(id: RpcId, code: number, message: string) {
  return json({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolError(id: RpcId, message: string) {
  return rpc(id, { isError: true, content: [{ type: "text", text: message }] });
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

async function readLimitedBody(request: Request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > maximumBytes) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > maximumBytes) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function submitReport(id: RpcId, params: Record<string, unknown> | null, bucket: R2Bucket | undefined) {
  if (params?.name !== toolName) return rpcError(id, -32602, "Unknown tool");
  const report = asObject(params.arguments);
  if (!report || !Array.isArray(report.posts) || !Number.isInteger(report.expectedCount) || report.expectedCount !== report.posts.length) {
    return toolError(id, "expectedCount must match the number of posts in the complete report.");
  }
  if (!bucket) return toolError(id, "Draft storage is unavailable. No report was accepted.");

  try {
    const { snapshot, receipt, reportPosts } = await prepareGrokXIntake(report);
    const draft = { ...receipt, receivedAt: snapshot.asOf, posts: reportPosts };
    await bucket.put(`${keyPrefix}/${receipt.day}/${receipt.digest}.json`, JSON.stringify(draft), {
      onlyIf: { etagDoesNotMatch: "*" },
      httpMetadata: { contentType: "application/json" },
    });
    return rpc(id, { content: [{ type: "text", text: JSON.stringify(receipt) }], structuredContent: receipt });
  } catch (error) {
    const message = error instanceof GrokXValidationError ? error.message : "Could not confirm durable storage for this report. Retry the complete report.";
    return toolError(id, message);
  }
}

export async function grokMcp(request: Request, env: Cloudflare.Env) {
  if (!acceptsKey(request, "X-Grok-Intake-Key", env.GROK_INTAKE_KEY)) return json({ error: "Unauthorized" }, 401);
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });

  let message: Record<string, unknown> | null;
  try {
    const body = await readLimitedBody(request);
    if (body === null) return json({ error: "Missing or oversized request body" }, 413);
    message = asObject(JSON.parse(body));
  } catch {
    return rpcError(null, -32700, "Invalid JSON");
  }

  const id = typeof message?.id === "string" || typeof message?.id === "number" ? message.id : null;
  if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") return rpcError(id, -32600, "Invalid request");
  const params = asObject(message.params);
  if (message.id === undefined && message.method.startsWith("notifications/")) return new Response(null, { status: 202 });

  switch (message.method) {
    case "initialize":
      return rpc(id, {
        protocolVersion: versions.find((version) => version === params?.protocolVersion) ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "nervos-grok-intake", version: "1.0.0" },
      });
    case "server/discover":
      return rpc(id, { supportedVersions: versions, capabilities: { tools: {} } });
    case "ping":
      return rpc(id, {});
    case "tools/list":
      return rpc(id, { tools: [reportTool] });
    case "tools/call":
      return submitReport(id, params, env.BUCKET);
    default:
      return rpcError(id, -32601, "Method not found");
  }
}

export async function grokReceipt(request: Request, env: Cloudflare.Env) {
  if (!acceptsKey(request, "X-Grok-Receipt-Key", env.GROK_RECEIPT_KEY)) return json({ error: "Unauthorized" }, 401);
  if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
  if (!env.BUCKET) return json({ error: "Draft storage is unavailable" }, 503);

  const { searchParams } = new URL(request.url);
  const day = searchParams.get("day") ?? "";
  const digest = searchParams.get("digest") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^[0-9a-f]{64}$/.test(digest)) {
    return json({ error: "Provide a valid day and digest" }, 400);
  }

  const draft = await env.BUCKET.get(`${keyPrefix}/${day}/${digest}.json`);
  if (!draft) return json({ error: "Draft not found" }, 404);
  return new Response(draft.body, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
