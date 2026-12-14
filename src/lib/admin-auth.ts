import crypto from "node:crypto";
import { cookies, headers } from "next/headers";

export const ADMIN_COOKIE_NAME = "rk_admin_auth";
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

// The admin cookie used to hold the raw admin password itself - a leaked
// cookie meant a leaked password, not just a leaked session. Instead it
// holds a timestamp plus an HMAC of that timestamp, keyed on the password
// (never sent to the browser) - valid only if the signature matches and the
// timestamp is within the session window, so a leaked cookie only grants a
// time-boxed session, never the real password.
export function makeSessionToken(secret: string): string {
  const issuedAt = Date.now().toString();
  const signature = crypto.createHmac("sha256", secret).update(issuedAt).digest("hex");
  return `${issuedAt}.${signature}`;
}

export function isValidSessionToken(token: string | undefined, secret: string): boolean {
  if (!token) return false;
  const [issuedAt, signature] = token.split(".");
  if (!issuedAt || !signature) return false;
  const expectedSignature = crypto.createHmac("sha256", secret).update(issuedAt).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expectedSignature);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  const age = Date.now() - Number(issuedAt);
  return age >= 0 && age <= SESSION_MAX_AGE_MS;
}

// Vercel sets this to the real client IP; falls back to one shared bucket
// locally, where there's no proxy to set it.
export async function clientIp(): Promise<string> {
  const hdrs = await headers();
  return hdrs.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function isAdminAuthed(): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  const store = await cookies();
  return isValidSessionToken(store.get(ADMIN_COOKIE_NAME)?.value, expected);
}
