import { parseMeasurement } from "../../../lib/audience";
import { recordAudience } from "../../../lib/audience-store";
import { siteOrigin, vercelOrigin } from "../../../lib/site-origins";

const reply = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV !== "production") return reply(404);
  const headers = request.headers;
  const origin = headers.get("origin");
  if ((origin !== siteOrigin && origin !== vercelOrigin) || origin !== "https://" + headers.get("host")
    || (headers.has("sec-fetch-site") && headers.get("sec-fetch-site") !== "same-origin")) return reply(403);
  if (headers.get("dnt") === "1" || headers.get("sec-gpc") === "1"
    || /bot\b|spider|crawler|prerender/i.test(headers.get("user-agent") ?? "")) return reply(204);
  if (headers.get("content-type")?.split(";")[0] !== "application/json") return reply(415);
  if (!request.body || Number(headers.get("content-length")) > 256) return reply(413);
  const reader = request.body.getReader();
  let text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (text.length + value.length > 256) return reply(413);
      text += new TextDecoder().decode(value);
    }
  } catch {
    return reply(400);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  let event;
  try {
    event = parseMeasurement(JSON.parse(text), Date.now());
  } catch {
    return reply(400);
  }
  if (!event) return reply(400);
  const recorded = await recordAudience(event, headers).catch(() => false);
  return reply(recorded ? 204 : 503);
}
