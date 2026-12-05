import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../errors/http-error.ts';

const providerTokensSchema = z.strictObject({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  accessExpiresAt: z.number().int().positive(),
});

export type ProviderTokens = z.infer<typeof providerTokensSchema>;

function encryptionKey(): Buffer {
  const value = process.env['SESSION_ENCRYPTION_KEY'];
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new HttpError(503, 'SESSION_ENCRYPTION_KEY must be configured as 32 bytes in hexadecimal.');
  }
  return Buffer.from(value, 'hex');
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRateLimitEmail(email: string): string {
  const key = createHmac('sha256', encryptionKey()).update('auth-rate-limit-v1').digest();
  return createHmac('sha256', key).update(email).digest('hex');
}

export function hashSessionToken(token: string): string {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new HttpError(401, 'Session is invalid or expired.');
  return createHash('sha256').update(token).digest('hex');
}

export function encryptProviderTokens(tokens: ProviderTokens): Uint8Array<ArrayBuffer> {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), 'utf8'), cipher.final()]);
  return Uint8Array.from(Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]));
}

export function decryptProviderTokens(encrypted: Uint8Array): ProviderTokens {
  const key = encryptionKey();
  const data = Buffer.from(encrypted);
  if (data.length < 29) throw new HttpError(503, 'Stored session credentials are invalid.');
  let plaintext: string;
  try {
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(12, 28));
    plaintext = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
  } catch {
    throw new HttpError(503, 'Stored session credentials could not be decrypted.');
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(plaintext);
  } catch {
    throw new HttpError(503, 'Stored session credentials are invalid.');
  }
  const parsed = providerTokensSchema.safeParse(decoded);
  if (!parsed.success) throw new HttpError(503, 'Stored session credentials are invalid.');
  return parsed.data;
}
