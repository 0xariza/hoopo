import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * The host cron's `Authorization: Bearer <CRON_SECRET>` (PLAN §1, Jobs). Refused when the secret is
 * missing or shorter than 32 characters, so an unset variable never opens the route.
 */
export function isCronRequest(authorization: string | null, secret = process.env.CRON_SECRET) {
  if (!secret || secret.length < 32 || !authorization) return false;
  return timingSafeEqual(digest(authorization), digest(`Bearer ${secret}`));
}
