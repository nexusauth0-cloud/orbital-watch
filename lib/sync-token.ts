import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_TTL_MS = 10 * 60_000;

/**
 * Short-lived, HMAC-signed token for the in-app Sync button. The shared key
 * itself never reaches the browser.
 */
export function createSyncToken(): string {
  const key = process.env.ORBITAL_WATCH_SYNC_KEY;
  if (!key) return "";
  const expires = String(Date.now() + TOKEN_TTL_MS);
  const signature = createHmac("sha256", key).update(expires).digest("base64url");
  return `${expires}.${signature}`;
}

export function verifySyncToken(token: string | null): boolean {
  const key = process.env.ORBITAL_WATCH_SYNC_KEY;
  if (!key || !token) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [expires, signature] = parts;
  const expiry = Number(expires);
  const now = Date.now();
  if (!Number.isFinite(expiry) || expiry < now || expiry > now + TOKEN_TTL_MS) return false;

  const expected = createHmac("sha256", key).update(expires).digest("base64url");
  const suppliedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (suppliedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(suppliedBuffer, expectedBuffer);
}
