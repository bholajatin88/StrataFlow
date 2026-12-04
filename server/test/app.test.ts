import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { analysisSchema } from '../src/schemas/analysis.ts';
import { AiConfigurationError } from '../src/services/analysis.ts';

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
