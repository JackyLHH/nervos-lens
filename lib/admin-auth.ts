import "server-only";

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { siteOrigin, vercelOrigin } from "./site-origins";

export const adminSessionCookie = process.env.NODE_ENV === "production"
  ? "__Host-nervos_lens_admin"
  : "nervos_lens_admin";
const sessionSeconds = 8 * 60 * 60;
const accessKeyPattern = /^[0-9a-f]{64}$/;
const sessionPattern = /^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/;

function accessKey() {
  const value = process.env.NERVOS_LENS_ADMIN_KEY;
  return value && accessKeyPattern.test(value) ? value : null;
}

export function isAdminConfigured() {
  return accessKey() !== null;
}

function sign(key: string, value: string) {
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(`nervos-lens:admin:v1:${value}`)
    .digest("hex");
}

export function createAdminSession(password: unknown) {
  const key = accessKey();
  if (!key || typeof password !== "string" || !accessKeyPattern.test(password)
    || !timingSafeEqual(Buffer.from(password, "hex"), Buffer.from(key, "hex"))) return null;

  const expiration = Math.floor(Date.now() / 1000) + sessionSeconds;
  const value = `${expiration}.${randomBytes(16).toString("hex")}`;
  return `${value}.${sign(key, value)}`;
}

export async function isAdminAuthenticated() {
  const key = accessKey();
  if (!key) return false;

  const value = (await cookies()).get(adminSessionCookie)?.value ?? "";
  const match = sessionPattern.exec(value);
  if (!match) return false;

  const [, expiration, nonce, signature] = match;
  const now = Math.floor(Date.now() / 1000);
  if (Number(expiration) <= now || Number(expiration) > now + sessionSeconds) return false;

  const expected = sign(key, `${expiration}.${nonce}`);
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
}

export function adminCookieOptions(maxAge = sessionSeconds) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/",
    maxAge,
  };
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;

  const canonicalOrigin = process.env.NERVOS_LENS_ADMIN_ORIGIN;
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  if (canonicalOrigin) return origin === canonicalOrigin && host === new URL(canonicalOrigin).host;
  if (process.env.VERCEL_ENV === "production") {
    return (origin === siteOrigin || origin === vercelOrigin) && origin === `https://${host}`;
  }
  return origin === `${url.protocol}//${host}`;
}
