import "server-only";
import { createHmac } from "node:crypto";
import { isSection, type Action, type Measurement } from "./audience";

export type AudienceRow = {
  day: string;
  section: string;
  views: number;
  visitors: number;
  measured: number;
  activeMs: number;
} & Record<Action, number>;

async function rpc(name: "lens_report" | "lens_record", data: Record<string, unknown>) {
  const url = process.env.LENS_STATS_URL;
  const apikey = process.env.LENS_STATS_PUBLISHABLE_KEY;
  const key = process.env.LENS_STATS_SECRET;
  if (!url || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !apikey || !key) return null;
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey, "x-lens-key": key },
    body: JSON.stringify(data),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  return response;
}

export async function recordAudience(event: Measurement, headers: Headers) {
  const secret = process.env.LENS_STATS_SECRET;
  if (!secret) return false;
  // Each UTC day has an independent 65,536-bit reach counter. Only the bit
  // position leaves this function, never the incoming IP or browser headers.
  const address = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for") ?? "";
  const slot = event.kind === "view" ? createHmac("sha256", secret)
    .update(JSON.stringify(["reach-v1", event.day, address.split(",")[0].trim(), headers.get("user-agent")]))
    .digest().readUInt16BE(0) : null;
  const response = await rpc("lens_record", {
    p_day: event.day, p_section: event.section, p_kind: event.kind,
    p_slot: slot, p_ms: event.ms ?? 0, p_first: event.first ?? false,
  });
  return response !== null;
}

function validRow(row: AudienceRow) {
  return row && /^\d{4}-\d{2}-\d{2}$/.test(row.day) && (row.section === "all" || isSection(row.section))
    && [row.views, row.visitors, row.measured, row.activeMs, row.pdf, row.jpg,
      row.markdown, row.shareX, row.originals].every(n => Number.isSafeInteger(n) && n >= 0);
}

export async function readAudience(): Promise<AudienceRow[] | null> {
  try {
    const result = await rpc("lens_report", {});
    const rows = await result?.json();
    return Array.isArray(rows) && rows.every(validRow) ? rows : null;
  } catch {
    return null;
  }
}
