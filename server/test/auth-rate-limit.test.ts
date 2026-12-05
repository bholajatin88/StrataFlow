import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.ts';
import { database } from '../src/config/database.ts';
import { deleteExpiredAuthRateLimitBatch, limitAuthentication } from '../src/services/auth-rate-limit.ts';
import { hashRateLimitEmail } from '../src/services/session-crypto.ts';

const previousUrl = process.env['DATABASE_URL'];
const previousKey = process.env['SESSION_ENCRYPTION_KEY'];
process.env['DATABASE_URL'] = 'postgresql://user:password@localhost:5432/strataflow';
process.env['SESSION_ENCRYPTION_KEY'] = 'ab'.repeat(32);
const client = database();
const query = mock.fn(async () => [{ attempts: 20 }]);
const cleanup = mock.fn(async () => 0);
client.$queryRaw = query;
client.$executeRaw = cleanup;

after(async () => {
  if (previousUrl === undefined) delete process.env['DATABASE_URL'];
  else process.env['DATABASE_URL'] = previousUrl;
  if (previousKey === undefined) delete process.env['SESSION_ENCRYPTION_KEY'];
  else process.env['SESSION_ENCRYPTION_KEY'] = previousKey;
  await client.$disconnect();
});

test('allows the twentieth request and rejects the twenty-first', async () => {
  await limitAuthentication('person@example.com');
  const args = query.mock.calls[0]?.arguments;
  assert.equal(args?.[1], hashRateLimitEmail('person@example.com'));
  assert.doesNotMatch(JSON.stringify(args), /person@example\.com/);
  query.mock.mockImplementationOnce(async () => [{ attempts: 21 }]);
  await assert.rejects(limitAuthentication('person@example.com'), { status: 429 });
});

test('enables the database-backed limit on production authentication routes', async () => {
  const previous = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
  let server;
  try {
    server = createApp(undefined, undefined, 'https://client.example.test', undefined, 'true')
      .listen(0, '127.0.0.1');
  } finally {
    if (previous === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = previous;
  }
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    query.mock.mockImplementationOnce(async () => [{ attempts: 21 }]);
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: 'https://client.example.test', 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
      body: JSON.stringify({ email: 'person@example.com', password: 'valid-password' }),
    });
    assert.equal(response.status, 429);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('fails closed when the database or encryption key is unavailable', async () => {
  query.mock.mockImplementationOnce(async () => { throw new Error('Database unavailable'); });
  await assert.rejects(limitAuthentication('person@example.com'), /Database unavailable/);
  delete process.env['SESSION_ENCRYPTION_KEY'];
  await assert.rejects(limitAuthentication('person@example.com'), { status: 503 });
  process.env['SESSION_ENCRYPTION_KEY'] = 'ab'.repeat(32);
});

test('cleans expired rate limit buckets in bounded batches', async () => {
  cleanup.mock.mockImplementationOnce(async () => 1000);
  assert.equal(await deleteExpiredAuthRateLimitBatch(), true);
  assert.equal(await deleteExpiredAuthRateLimitBatch(), false);
  assert.match(String(cleanup.mock.calls[0]?.arguments[0]), /"expiresAt" < clock_timestamp\(\)/);
});
