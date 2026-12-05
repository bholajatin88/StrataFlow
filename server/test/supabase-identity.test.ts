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
        email: 'user@example.com', token: '00123456', type: 'signup', gotrue_meta_security: {},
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
    await supabaseIdentity.verifyEmail('user@example.com', '00123456');
    assert.deepEqual(calls, ['/auth/v1/verify', '/auth/v1/logout']);
  } finally {
    fetchMock.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});

test('resends signup confirmation and surfaces provider rate limits', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  let requests = 0;
  const fetchMock = mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new URL(input instanceof Request ? input.url : input.toString()).pathname, '/auth/v1/resend');
    const body: { type: string; email: string } = JSON.parse(String(init?.body));
    assert.equal(body.type, 'signup');
    assert.equal(body.email, 'user@example.com');
    requests++;
    return requests === 1
      ? Response.json({})
      : Response.json({ error_code: 'over_email_send_rate_limit', msg: 'Rate limit' }, { status: 429 });
  });
  try {
    await supabaseIdentity.resendVerification('user@example.com');
    await assert.rejects(supabaseIdentity.resendVerification('user@example.com'), (error: unknown) =>
      error instanceof HttpError && error.status === 429,
    );
  } finally {
    fetchMock.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});

test('requests a recovery email and surfaces provider rate limits', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  let requests = 0;
  const fetchMock = mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new URL(input instanceof Request ? input.url : input.toString()).pathname, '/auth/v1/recover');
    assert.equal(JSON.parse(String(init?.body)).email, 'user@example.com');
    requests++;
    return requests === 1
      ? Response.json({})
      : Response.json({ error_code: 'over_email_send_rate_limit', msg: 'Rate limit' }, { status: 429 });
  });
  try {
    await supabaseIdentity.requestPasswordReset('user@example.com');
    await assert.rejects(supabaseIdentity.requestPasswordReset('user@example.com'), (error: unknown) =>
      error instanceof HttpError && error.status === 429,
    );
  } finally {
    fetchMock.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});

test('exchanges a recovery hash, updates the password and revokes sessions', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  const calls: string[] = [];
  let updateFails = false;
  let verifyFails = false;
  let logoutFails = false;
  const revokeSessions = async (id: string) => {
    assert.equal(id, 'user-id');
    calls.push('app-session-revocation');
  };
  const fetchMock = mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push(url.pathname);
    if (url.pathname === '/auth/v1/verify') {
      assert.deepEqual(JSON.parse(String(init?.body)), {
        token_hash: 'recovery-hash', type: 'recovery', gotrue_meta_security: {},
      });
      if (verifyFails) return Response.json({ msg: 'Expired token' }, { status: 401 });
      return Response.json({
        access_token: 'temporary-access-token', refresh_token: 'temporary-refresh-token',
        expires_in: 3600, token_type: 'bearer',
        user: { id: 'user-id', email: 'user@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      });
    }
    if (url.pathname === '/auth/v1/user') {
      assert.equal(init?.method, 'PUT');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer temporary-access-token');
      assert.deepEqual(JSON.parse(String(init?.body)), {
        password: 'new-password', code_challenge: null, code_challenge_method: null,
      });
      return updateFails
        ? Response.json({ msg: 'Password rejected' }, { status: 422 })
        : Response.json({ id: 'user-id', email: 'user@example.com' });
    }
    if (url.pathname === '/auth/v1/logout') {
      assert.equal(url.searchParams.get('scope'), 'global');
      assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer temporary-access-token');
      if (logoutFails) return Response.json({ msg: 'Provider unavailable' }, { status: 500 });
      return new Response(null, { status: 204 });
    }
    throw new Error('Unexpected provider request');
  });
  try {
    await supabaseIdentity.resetPassword('recovery-hash', 'new-password', revokeSessions);
    assert.deepEqual(calls, ['/auth/v1/verify', 'app-session-revocation', '/auth/v1/user', '/auth/v1/logout']);
    calls.length = 0;
    updateFails = true;
    await assert.rejects(supabaseIdentity.resetPassword('recovery-hash', 'new-password', revokeSessions), (error: unknown) =>
      error instanceof HttpError && error.status === 400 && error.message.includes('request a new recovery link'),
    );
    assert.deepEqual(calls, ['/auth/v1/verify', 'app-session-revocation', '/auth/v1/user', '/auth/v1/logout']);
    calls.length = 0;
    verifyFails = true;
    await assert.rejects(supabaseIdentity.resetPassword('recovery-hash', 'new-password', revokeSessions), (error: unknown) =>
      error instanceof HttpError && error.status === 400 && error.message.includes('invalid or expired'),
    );
    assert.deepEqual(calls, ['/auth/v1/verify']);
    calls.length = 0;
    verifyFails = false;
    updateFails = false;
    logoutFails = true;
    const log = mock.method(console, 'error', () => {});
    try {
      await assert.rejects(supabaseIdentity.resetPassword('recovery-hash', 'new-password', revokeSessions), (error: unknown) =>
        error instanceof HttpError && error.status === 502 && error.message.includes('may have changed'),
      );
    } finally {
      log.mock.restore();
    }
  } finally {
    fetchMock.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});

test('distinguishes unverified email from invalid credentials during login', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  let requests = 0;
  const fetchMock = mock.method(globalThis, 'fetch', async () => {
    requests++;
    return Response.json({
      error_code: requests === 1 ? 'email_not_confirmed' : 'invalid_credentials',
      msg: 'Authentication failed',
    }, { status: 400 });
  });
  try {
    await assert.rejects(supabaseIdentity.login('user@example.com', 'password123'), (error: unknown) =>
      error instanceof HttpError && error.status === 403 && error.code === 'EMAIL_NOT_VERIFIED',
    );
    await assert.rejects(supabaseIdentity.login('user@example.com', 'wrong-password'), (error: unknown) =>
      error instanceof HttpError && error.status === 401 && error.code === undefined &&
      error.message === 'Invalid email or password.',
    );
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

test('logs a safe hint for a provider email failure without logging registration secrets', async () => {
  const previousUrl = process.env['SUPABASE_URL'];
  const previousKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  process.env['SUPABASE_URL'] = 'https://auth.example.test';
  process.env['SUPABASE_PUBLISHABLE_KEY'] = 'test-publishable-key';
  let requests = 0;
  const fetchMock = mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests === 1
      ? Response.json({ msg: 'Error sending confirmation email' }, { status: 500 })
      : Response.json({ error_code: 'provider_failure', msg: 'sensitive-provider-message' }, { status: 400 });
  });
  const log = mock.method(console, 'error', () => {});

  try {
    await assert.rejects(supabaseIdentity.register('user@example.com', 'secret-password'), (error: unknown) =>
      error instanceof HttpError && error.status === 502,
    );
    assert.equal(log.mock.callCount(), 1);
    const output = log.mock.calls[0]?.arguments.join(' ');
    assert.match(output ?? '', /registration failed with status 500 \(code: unknown; hint: email delivery failed\)/);
    assert.doesNotMatch(output ?? '', /secret-password|user@example\.com|test-publishable-key/);
    await assert.rejects(supabaseIdentity.register('user@example.com', 'secret-password'), (error: unknown) =>
      error instanceof HttpError && error.status === 502,
    );
    const secondOutput = log.mock.calls[1]?.arguments.join(' ');
    assert.match(secondOutput ?? '', /status 400 \(code: provider_failure; hint: none\)/);
    assert.doesNotMatch(secondOutput ?? '', /sensitive-provider-message|secret-password|user@example\.com|test-publishable-key/);
  } finally {
    fetchMock.mock.restore();
    log.mock.restore();
    if (previousUrl === undefined) delete process.env['SUPABASE_URL'];
    else process.env['SUPABASE_URL'] = previousUrl;
    if (previousKey === undefined) delete process.env['SUPABASE_PUBLISHABLE_KEY'];
    else process.env['SUPABASE_PUBLISHABLE_KEY'] = previousKey;
  }
});
