import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serverConfig } from '../src/config/server.ts';

const production = {
  NODE_ENV: 'production',
  PUBLIC_SERVER_ENABLED: 'true',
  SECURE_COOKIES: 'true',
  CLIENT_ORIGIN: 'https://client.example.com',
  DATABASE_URL: 'postgresql://user:password@localhost:5432/strataflow',
  SUPABASE_URL: 'https://auth.example.com',
  SUPABASE_PUBLISHABLE_KEY: 'test-key',
  SESSION_ENCRYPTION_KEY: 'ab'.repeat(32),
  PORT: '10000',
};

test('binds local development to loopback and opted-in production to the configured public port', () => {
  assert.deepEqual(serverConfig({}), { host: '127.0.0.1', port: 3000 });
  assert.deepEqual(serverConfig(production), { host: '0.0.0.0', port: 10000 });
});

test('rejects unsafe or incomplete production settings', () => {
  for (const [setting, value] of [
    ['PUBLIC_SERVER_ENABLED', undefined],
    ['SECURE_COOKIES', 'false'],
    ['CLIENT_ORIGIN', 'http://client.example.com'],
    ['CLIENT_ORIGIN', 'https://client.example.com/path'],
    ['DATABASE_URL', 'https://database.example.com'],
    ['SUPABASE_URL', 'http://auth.example.com'],
    ['SUPABASE_PUBLISHABLE_KEY', ''],
    ['SESSION_ENCRYPTION_KEY', 'invalid'],
    ['PORT', '70000'],
  ] as const) {
    assert.throws(() => serverConfig({ ...production, [setting]: value }), setting);
  }
});
