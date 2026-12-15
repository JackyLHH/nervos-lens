import { NextResponse } from "next/server";
import {
  adminCookieOptions,
  adminSessionCookie,
  createAdminSession,
  isAdminConfigured,
  isSameOrigin,
} from "../../../../lib/admin-auth";

const headers = { "Cache-Control": "private, no-store" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers });
}

async function readPassword(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(1024);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > bytes.byteLength) return null;
      bytes.set(value, length);
      length += value.byteLength;
    }
    const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
    return typeof payload?.password === "string" ? payload.password : null;
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return error("This request must come from Nervos Lens.", 403);
  if (!isAdminConfigured()) return error("Admin sign-in is unavailable.", 503);

  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return error("Expected a JSON sign-in request.", 415);

  const session = createAdminSession(await readPassword(request));
  if (!session) return error("The access key is invalid.", 401);

  const response = NextResponse.json({ ok: true }, { headers });
  response.cookies.set(adminSessionCookie, session, adminCookieOptions());
  return response;
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return error("This request must come from Nervos Lens.", 403);

  const response = NextResponse.json({ ok: true }, { headers });
  response.cookies.set(adminSessionCookie, "", adminCookieOptions(0));
  return response;
}
