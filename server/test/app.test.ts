import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { analysisSchema } from '../src/schemas/analysis.ts';
import { AiConfigurationError } from '../src/services/analysis.ts';
import express from 'express';
import { errorHandler } from '../src/middleware/error-handler.ts';

let server: Server;
let baseUrl: string;

before(async () => {
  server = createApp(async (text) => {
    if (text === 'not configured') throw new AiConfigurationError('Missing AI configuration.');
    return { priority: 'HIGH', summary: 'A problem occurred. Investigate it.', nextActions: ['Investigate'] };
  }).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('returns a validated analysis', async () => {
  const response = await fetch(`${baseUrl}/api/analysis`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Ticket description' }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    priority: 'HIGH', summary: 'A problem occurred. Investigate it.', nextActions: ['Investigate'],
  });
});

test('does not expose the development analysis endpoint in production', async () => {
  const previous = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
  let productionServer: Server;
  try {
    productionServer = createApp(async () => {
      throw new Error('Production must not call the analysis service.');
    }).listen(0, '127.0.0.1');
  } finally {
    if (previous === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = previous;
  }

  await new Promise<void>((resolve) => productionServer.once('listening', resolve));
  try {
    const port = (productionServer.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/analysis`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Ticket description' }),
    });
    assert.equal(response.status, 404);
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(health.status, 200);
  } finally {
    await new Promise<void>((resolve, reject) => productionServer.close((error) => error ? reject(error) : resolve()));
  }
});

test('exposes configured verification expiry with a default and rejects invalid settings', async () => {
  const previous = process.env['VERIFICATION_CODE_EXPIRY_SECONDS'];
  try {
    for (const [value, expected] of [[undefined, 600], ['120', 120]] as const) {
      if (value === undefined) delete process.env['VERIFICATION_CODE_EXPIRY_SECONDS'];
      else process.env['VERIFICATION_CODE_EXPIRY_SECONDS'] = value;
      const settingsServer = createApp().listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => settingsServer.once('listening', resolve));
      try {
        const port = (settingsServer.address() as AddressInfo).port;
        const response = await fetch(`http://127.0.0.1:${port}/api/auth/settings`);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), { verificationCodeExpirySeconds: expected });
      } finally {
        await new Promise<void>((resolve, reject) => settingsServer.close((error) => error ? reject(error) : resolve()));
      }
    }
    for (const value of ['', '0', '-1', '1.5', 'not-a-number']) {
      process.env['VERIFICATION_CODE_EXPIRY_SECONDS'] = value;
      assert.throws(() => createApp(), /VERIFICATION_CODE_EXPIRY_SECONDS must be a positive integer/);
    }
  } finally {
    if (previous === undefined) delete process.env['VERIFICATION_CODE_EXPIRY_SECONDS'];
    else process.env['VERIFICATION_CODE_EXPIRY_SECONDS'] = previous;
  }
});

test('rejects invalid input and missing configuration', async () => {
  for (const [body, status] of [
    [{ text: '  ' }, 400],
    [{ text: 'x'.repeat(10_001) }, 400],
    [{ text: 'valid', extra: true }, 400],
    [{ text: 'not configured' }, 503],
  ] as const) {
    const response = await fetch(`${baseUrl}/api/analysis`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(response.status, status);
  }
});

test('rejects malformed JSON and non-JSON requests', async () => {
  const malformed = await fetch(`${baseUrl}/api/analysis`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{',
  });
  assert.equal(malformed.status, 400);
  const plain = await fetch(`${baseUrl}/api/analysis`, { method: 'POST', body: 'text' });
  assert.equal(plain.status, 415);
});

test('rejects malformed Claude analysis', () => {
  assert.equal(analysisSchema.safeParse({
    priority: 'CRITICAL', summary: 'A problem occurred.', nextActions: [],
  }).success, false);
});

test('logs unexpected failures without exposing error details or request data', async () => {
  const app = express();
  app.get('/failure', () => { throw new TypeError('secret-error-message'); });
  app.use(errorHandler);
  const failingServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => failingServer.once('listening', resolve));
  const log = mock.method(console, 'error', () => {});
  try {
    const port = (failingServer.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/failure?password=secret-password`);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Internal server error.' });
    assert.equal(log.mock.callCount(), 1);
    const output = log.mock.calls[0]?.arguments.join(' ');
    assert.equal(output, 'Request failed: TypeError.');
    assert.doesNotMatch(output ?? '', /secret/);
  } finally {
    log.mock.restore();
    await new Promise<void>((resolve, reject) => failingServer.close((error) => error ? reject(error) : resolve()));
  }
});
