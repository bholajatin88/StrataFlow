import { database } from '../config/database.ts';
import { describeError } from '../errors/error-description.ts';
import { HttpError } from '../errors/http-error.ts';
import { hashRateLimitEmail } from './session-crypto.ts';

export type AuthRateLimiter = (email: string) => Promise<void>;

export const limitAuthentication: AuthRateLimiter = async (email) => {
  const key = hashRateLimitEmail(email);
  const rows = await database().$queryRaw<{ attempts: number }[]>`
    WITH reference AS (SELECT clock_timestamp() AS "now")
    INSERT INTO "AuthRateLimit" ("key", "attempts", "expiresAt")
    SELECT ${key}, 1, "now" + INTERVAL '15 minutes' FROM reference
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN "AuthRateLimit"."expiresAt" <= (SELECT "now" FROM reference) THEN 1
        ELSE LEAST("AuthRateLimit"."attempts" + 1, 21)
      END,
      "expiresAt" = CASE
        WHEN "AuthRateLimit"."expiresAt" <= (SELECT "now" FROM reference)
          THEN (SELECT "now" FROM reference) + INTERVAL '15 minutes'
        ELSE "AuthRateLimit"."expiresAt"
      END
    RETURNING "attempts"
  `;
  const result = rows[0];
  if (!result) throw new Error('Authentication rate limit returned no result.');
  if (result.attempts > 20) throw new HttpError(429, 'Too many authentication attempts. Try again later.');
};

export async function deleteExpiredAuthRateLimitBatch(): Promise<boolean> {
  const deleted = await database().$executeRaw`
    DELETE FROM "AuthRateLimit"
    WHERE "key" IN (
      SELECT "key" FROM "AuthRateLimit"
      WHERE "expiresAt" < clock_timestamp()
      ORDER BY "expiresAt"
      LIMIT 1000
    ) AND "expiresAt" < clock_timestamp()
  `;
  return deleted === 1000;
}

export function startAuthRateLimitCleanup(): void {
  const run = async (): Promise<void> => {
    let delay: number;
    try {
      delay = await deleteExpiredAuthRateLimitBatch() ? 1000 : 60 * 60 * 1000;
    } catch (error) {
      console.error(`Authentication rate limit cleanup failed: ${describeError(error)}.`);
      delay = 60 * 60 * 1000;
    }
    setTimeout(() => { void run(); }, delay).unref();
  };
  void run();
}
