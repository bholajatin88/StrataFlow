import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { HttpError } from '../src/errors/http-error.ts';
import type { IdentityProvider, IdentitySession } from '../src/services/identity.ts';
import { hashSessionToken } from '../src/services/session-crypto.ts';
import { createSessionService } from '../src/services/sessions.ts';
import { TestSessionRepository } from './session-repository.ts';

const user = { id: 'user-id', email: 'user@example.com' };
const providerSession: IdentitySession = {
  user, accessToken: 'provider-access-token', refreshToken: 'provider-refresh-token', expiresIn: 3600,
};
let refreshes = 0;
const identity: IdentityProvider = {
  async register() { throw new Error('Not used.'); },
  async resendVerification() { throw new Error('Not used.'); },
  async verifyEmail() { throw new Error('Not used.'); },
  async requestPasswordReset() { throw new Error('Not used.'); },
  async resetPassword() { throw new Error('Not used.'); },
  async login() { throw new Error('Not used.'); },
  async getUser() { return user; },
  async refresh() {
    refreshes++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { ...providerSession, accessToken: 'rotated-access', refreshToken: 'rotated-refresh' };
  },
  async logout() {},
};

const previousKey = process.env['SESSION_ENCRYPTION_KEY'];
before(() => { process.env['SESSION_ENCRYPTION_KEY'] = 'ab'.repeat(32); });
after(() => {
  if (previousKey === undefined) delete process.env['SESSION_ENCRYPTION_KEY'];
  else process.env['SESSION_ENCRYPTION_KEY'] = previousKey;
});

test('stores only hashed browser credentials and encrypted provider credentials; revocation blocks reuse', async () => {
  const repository = new TestSessionRepository();
  const service = createSessionService(identity, repository);
  const token = await service.create(providerSession, 'Example browser');
  const stored = repository.records.get(hashSessionToken(token));
  assert.ok(stored);
  assert.notEqual(stored.tokenHash, token);
  assert.ok(stored.encryptedProviderTokens);
  assert.doesNotMatch(Buffer.from(stored.encryptedProviderTokens).toString('utf8'), /provider-access-token|provider-refresh-token/);
  const authenticated = await service.authenticate(token);
  assert.deepEqual(authenticated.user, user);
  assert.equal((await service.list(user, authenticated.sessionId))[0]?.current, true);
  await service.logout(token);
  assert.equal(stored.encryptedProviderTokens, null);
  await assert.rejects(service.authenticate(token), (error: unknown) => error instanceof HttpError && error.status === 401);
});

test('enforces inactivity and maximum lifetime and rejects tampered ciphertext', async () => {
  const repository = new TestSessionRepository();
  const service = createSessionService(identity, repository);
  const token = await service.create(providerSession, undefined);
  const stored = repository.records.get(hashSessionToken(token));
  assert.ok(stored?.encryptedProviderTokens);
  stored.lastActivityAt = new Date(Date.now() - 30 * 60 * 1000);
  await assert.rejects(service.authenticate(token), (error: unknown) => error instanceof HttpError && error.status === 401);
  stored.lastActivityAt = new Date();
  stored.expiresAt = new Date(Date.now() - 1);
  await assert.rejects(service.authenticate(token), (error: unknown) => error instanceof HttpError && error.status === 401);
  stored.expiresAt = new Date(Date.now() + 60_000);
  stored.encryptedProviderTokens[0] = (stored.encryptedProviderTokens[0] ?? 0) ^ 1;
  await assert.rejects(service.authenticate(token), (error: unknown) => error instanceof HttpError && error.status === 503);
});

test('serializes concurrent refreshes and restricts session revocation to the owner', async () => {
  const repository = new TestSessionRepository();
  const service = createSessionService(identity, repository);
  refreshes = 0;
  const token = await service.create({ ...providerSession, expiresIn: 0 }, undefined);
  const results = await Promise.all(Array.from({ length: 5 }, () => service.authenticate(token)));
  assert.equal(refreshes, 1);
  const id = results[0]!.sessionId;
  await assert.rejects(service.revoke({ id: 'other-user', email: 'other@example.com' }, id),
    (error: unknown) => error instanceof HttpError && error.status === 404);
  await service.revoke(user, id);
  await assert.rejects(service.authenticate(token), (error: unknown) => error instanceof HttpError && error.status === 401);
});

test('fails closed when the session key is missing', async () => {
  const repository = new TestSessionRepository();
  const service = createSessionService(identity, repository);
  const key = process.env['SESSION_ENCRYPTION_KEY'];
  delete process.env['SESSION_ENCRYPTION_KEY'];
  try {
    await assert.rejects(service.create(providerSession, undefined),
      (error: unknown) => error instanceof HttpError && error.status === 503);
    assert.equal(repository.records.size, 0);
  } finally {
    if (key !== undefined) process.env['SESSION_ENCRYPTION_KEY'] = key;
  }
});
