import { createHmac, timingSafeEqual } from "node:crypto";

// The local reviewer signs only this request. Never send the admin key or
// accept the sign-in cookie as authority to import a batch.
export function signRedditReview(key: string, body: string, timestamp = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid reviewer key.");
  const digest = createHmac("sha256", Buffer.from(key, "hex"))
    .update("nervos-lens:reddit-review:v1:" + timestamp + ":" + body).digest("hex");
  return timestamp + "." + digest;
}

export function verifiedRedditReview(signature: string | null, body: string) {
  const key = process.env.NERVOS_LENS_ADMIN_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(key) || !signature || !/^\d{13}\.[a-f0-9]{64}$/.test(signature)) return false;
  const timestamp = Number(signature.slice(0, 13));
  if (Math.abs(Date.now() - timestamp) > 90_000) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(signRedditReview(key, body, timestamp)));
}
