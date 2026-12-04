import assert from 'node:assert/strict';
import { test, mock } from 'node:test';
import { HttpError } from '../src/errors/http-error.ts';
import { supabaseIdentity } from '../src/services/supabase-identity.ts';

test('verification sends the code to Supabase and revokes the temporary session', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  const calls: string[] = [];
  const fetchMock = mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push(url.pathname);
    if (url.pathname === '/auth/v1/verify') {
      assert.deepEqual(JSON.parse(String(init?.body)), {
        email: 'user@example.com', token: '123456', type: 'signup', gotrue_meta_security: {},
      });
      return Response.json({
        access_token: 'temporary-access-token',
        refresh_token: 'temporary-refresh-token',
        expires_in: 3600,
        token_type: 'bearer',
        user: { id: 'user-id', email: 'user@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      });
    }
    if (url.pathname === '/auth/v1/logout') {
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer temporary-access-token');
      return new Response(null, { status: 204 });
    }
    throw new Error('Unexpected provider request');
  });

  try {
    await supabaseIdentity.verifyEmail('user@example.com', '123456');
    assert.deepEqual(calls, ['/auth/v1/verify', '/auth/v1/logout']);
  } finally {
    fetchMock.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});

test('fails explicitly when provider configuration is missing or invalid', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  try {
    for (const url of [undefined, 'not-a-url']) {
      if (url === undefined) delete process.env['SUPABASE_URL'];
      else process.env['SUPABASE_URL'] = url;
      await assert.rejects(supabaseIdentity.register('user@example.com', 'valid-password'), (error: unknown) =>
        error instanceof HttpError && error.status === 503,
      );
    }
  } finally {
    if (previousUrl !== undefined) process.env['SUPABASE_URL'] = previousUrl;
  }
});
