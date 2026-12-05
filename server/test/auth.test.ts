import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { HttpError } from '../src/errors/http-error.ts';
import type { WorkspaceMembership, WorkspaceRepository } from '../src/repositories/workspaces.ts';
import { createAuthService } from '../src/services/auth.ts';
import type { Identity, IdentityProvider, IdentitySession } from '../src/services/identity.ts';
import { createSessionService } from '../src/services/sessions.ts';
import { TestSessionRepository } from './session-repository.ts';

const origin = 'http://127.0.0.1:4200';
const user: Identity = { id: 'supabase-user-id', email: 'user@example.com' };
const session: IdentitySession = {
  user,
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  expiresIn: 3600,
};
let registered = false;
let resentEmail: string | undefined;
let recoveryEmail: string | undefined;
let recoveryPassword: string | undefined;
let verified = false;
let verifiedCode: string | undefined;
let loggedOut = false;
let membership: WorkspaceMembership | undefined;

const identity: IdentityProvider = {
  async register(email) { registered = email === user.email; },
  async resendVerification(email) {
    if (email === 'limited@example.com') throw new HttpError(429, 'Too many verification requests. Please try again later.');
    resentEmail = email;
  },
  async verifyEmail(email, code) {
    if (email !== user.email) throw new HttpError(400, 'Invalid code.');
    verified = true;
    verifiedCode = code;
  },
  async requestPasswordReset(email) { recoveryEmail = email; },
  async resetPassword(tokenHash, password, onVerified) {
    if (tokenHash !== 'valid-hash') throw new HttpError(400, 'The recovery link is invalid or expired. Request a new link.');
    await onVerified(user.id);
    recoveryPassword = password;
  },
  async login(email, password) {
    if (email === 'unverified@example.com' && password === 'valid-password') {
      throw new HttpError(403, 'Email verification is required.', 'EMAIL_NOT_VERIFIED');
    }
    if (email !== user.email || password !== 'valid-password') throw new HttpError(401, 'Invalid credentials.');
    return session;
  },
  async getUser(token) {
    if (token !== session.accessToken) throw new HttpError(401, 'Session is invalid or expired.');
    return user;
  },
  async refresh(token) {
    if (token !== session.refreshToken) throw new HttpError(401, 'Session is invalid or expired.');
    return session;
  },
  async logout(token) { loggedOut = token === session.accessToken; },
};

const workspaces: WorkspaceRepository = {
  async list(userId) { return userId === user.id && membership ? [membership] : []; },
  async createFirst(identityUser, name) {
    assert.equal(identityUser.id, user.id);
    if (membership) throw new HttpError(409, 'Workspace already exists.');
    membership = { id: 'workspace-id', name, role: 'ADMIN' };
    return membership;
  },
};

let server: Server;
let baseUrl: string;
const sessions = createSessionService(identity, new TestSessionRepository());
const previousSessionKey = process.env['SESSION_ENCRYPTION_KEY'];

before(async () => {
  process.env['SESSION_ENCRYPTION_KEY'] = 'ab'.repeat(32);
  const previous = process.env['REGISTRATION_ENABLED'];
  process.env['REGISTRATION_ENABLED'] = 'true';
  try {
    server = createApp(undefined, createAuthService(identity, workspaces, sessions), origin).listen(0, '127.0.0.1');
  } finally {
    if (previous === undefined) delete process.env['REGISTRATION_ENABLED'];
    else process.env['REGISTRATION_ENABLED'] = previous;
  }
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (previousSessionKey === undefined) delete process.env['SESSION_ENCRYPTION_KEY'];
  else process.env['SESSION_ENCRYPTION_KEY'] = previousSessionKey;
});

test('registers without starting a session', async () => {
  const response = await fetch(`${baseUrl}/register`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ email: 'USER@example.com', password: 'valid-password' }),
  });
  assert.equal(response.status, 202);
  assert.equal(registered, true);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('shares the account rate limit across authentication operations', async () => {
  const counts = new Map<string, number>();
  const limiter = async (email: string) => {
    const count = (counts.get(email) ?? 0) + 1;
    counts.set(email, count);
    if (count > 20) throw new HttpError(429, 'Too many authentication attempts. Try again later.');
  };
  const limitedServer = createApp(undefined, createAuthService(identity, workspaces, sessions), origin, undefined, undefined, 'true', limiter)
    .listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => limitedServer.once('listening', resolve));
  try {
    const port = (limitedServer.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}/api/auth`;
    const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
    for (let i = 0; i < 20; i++) {
      const response = await fetch(`${url}/login`, {
        method: 'POST', headers, body: JSON.stringify({ email: 'USER@example.com', password: 'wrong-password' }),
      });
      assert.equal(response.status, 401);
    }
    const blocked = await fetch(`${url}/request-password-reset`, {
      method: 'POST', headers, body: JSON.stringify({ email: user.email }),
    });
    assert.equal(blocked.status, 429);
    assert.equal(counts.get(user.email), 21);
  } finally {
    await new Promise<void>((resolve, reject) => limitedServer.close((error) => error ? reject(error) : resolve()));
  }
});

test('disables registration by default and when false, without blocking existing users', async () => {
  const previous = process.env['REGISTRATION_ENABLED'];
  delete process.env['REGISTRATION_ENABLED'];
  try {
    for (const setting of [undefined, 'false']) {
      const disabledServer = createApp(undefined, createAuthService(identity, workspaces, sessions), origin, undefined, undefined, setting)
        .listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => disabledServer.once('listening', resolve));
      try {
        const port = (disabledServer.address() as AddressInfo).port;
        const url = `http://127.0.0.1:${port}/api/auth`;
        const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
        registered = false;
        const registration = await fetch(`${url}/register`, {
          method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
        });
        assert.equal(registration.status, 403);
        assert.deepEqual(await registration.json(), { error: 'Registration is currently disabled.' });
        assert.equal(registered, false);
        for (const [path, body] of [
          ['login', { email: user.email, password: 'valid-password' }],
          ['verify-email', { email: user.email, code: '123456' }],
          ['resend-verification', { email: user.email }],
          ['request-password-reset', { email: user.email }],
        ] as const) {
          const response = await fetch(`${url}/${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
          assert.ok(response.ok, `${path} returned ${response.status}`);
        }
      } finally {
        await new Promise<void>((resolve, reject) => disabledServer.close((error) => error ? reject(error) : resolve()));
      }
    }
    assert.throws(
      () => createApp(undefined, undefined, origin, undefined, undefined, 'yes'),
      /REGISTRATION_ENABLED must be true or false/,
    );
  } finally {
    if (previous === undefined) delete process.env['REGISTRATION_ENABLED'];
    else process.env['REGISTRATION_ENABLED'] = previous;
  }
});

test('resends verification with validated email and handles rate limits', async () => {
  const resend = (body: object, suppliedOrigin = origin) => fetch(`${baseUrl}/resend-verification`, {
    method: 'POST',
    headers: { Origin: suppliedOrigin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify(body),
  });
  const response = await resend({ email: 'USER@example.com' });
  assert.equal(response.status, 202);
  assert.equal(resentEmail, 'user@example.com');
  assert.deepEqual(await response.json(), {
    message: 'If the address is eligible, check your email for a verification code.',
  });
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await resend({ email: 'invalid' })).status, 400);
  assert.equal((await resend({ email: user.email, extra: true })).status, 400);
  assert.equal((await resend({ email: user.email }, 'http://attacker.example')).status, 403);
  assert.equal((await resend({ email: 'limited@example.com' })).status, 429);
});

test('requests and completes password recovery with CSRF and input validation', async () => {
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  const request = (path: string, body: object, requestHeaders = headers) => fetch(`${baseUrl}/${path}`, {
    method: 'POST', headers: requestHeaders, body: JSON.stringify(body),
  });
  const sent = await request('request-password-reset', { email: 'USER@example.com' });
  assert.equal(sent.status, 202);
  assert.equal(recoveryEmail, user.email);
  assert.deepEqual(await sent.json(), { message: 'If the address is eligible, check your email for a recovery link.' });
  assert.equal((await request('request-password-reset', { email: 'invalid' })).status, 400);
  assert.equal((await request('reset-password', { tokenHash: '', password: 'valid-password' })).status, 400);
  assert.equal((await request('reset-password', { tokenHash: 'invalid', password: 'valid-password' })).status, 400);
  assert.equal((await request('reset-password', { tokenHash: 'valid-hash', password: 'short' })).status, 400);
  assert.equal((await request('reset-password', { tokenHash: 'valid-hash', password: 'valid-password' },
    { ...headers, Origin: 'http://attacker.example' })).status, 403);
  const reset = await request('reset-password', { tokenHash: 'valid-hash', password: 'valid-password' });
  assert.equal(reset.status, 200);
  assert.equal(recoveryPassword, 'valid-password');
  assert.match(reset.headers.get('set-cookie') ?? '', /strataflow_access=;/);
  assert.match(reset.headers.get('set-cookie') ?? '', /strataflow_refresh=;/);
});

test('verifies an email code without issuing a session', async () => {
  const response = await fetch(`${baseUrl}/verify-email`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ email: user.email, code: '123456' }),
  });
  assert.equal(response.status, 200);
  assert.equal(verified, true);
  assert.equal(response.headers.get('set-cookie'), null);
  for (const code of ['00123456', '0012345678']) {
    const accepted = await fetch(`${baseUrl}/verify-email`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(accepted.status, 200);
    assert.equal(verifiedCode, code);
  }
  for (const code of ['12345', '12345678901', '12345a']) {
    const invalid = await fetch(`${baseUrl}/verify-email`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(invalid.status, 400);
  }
});

test('rejects invalid credentials and cross-origin state changes', async () => {
  const invalid = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ email: user.email, password: 'bad-password' }),
  });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers.get('set-cookie'), null);
  for (const suppliedOrigin of ['http://attacker.example', undefined]) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
    if (suppliedOrigin) headers['Origin'] = suppliedOrigin;
    const response = await fetch(`${baseUrl}/login`, {
      method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
    });
    assert.equal(response.status, 403);
  }
  for (const header of [undefined, 'incorrect']) {
    const headers: Record<string, string> = { Origin: origin, 'Content-Type': 'application/json' };
    if (header) headers['X-StrataFlow-Request'] = header;
    const response = await fetch(`${baseUrl}/login`, {
      method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('set-cookie'), null);
  }
});

test('returns a distinct unverified-email response without starting a session', async () => {
  const response = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ email: 'unverified@example.com', password: 'valid-password' }),
  });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), {
    error: 'Email verification is required.',
    code: 'EMAIL_NOT_VERIFIED',
  });
  assert.equal(response.headers.get('set-cookie'), null);
});

test('supports credentialed CORS only for the configured origin', async () => {
  const response = await fetch(`${baseUrl}/login`, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-strataflow-request' },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  assert.match(response.headers.get('access-control-allow-headers') ?? '', /x-strataflow-request/i);
  const denied = await fetch(`${baseUrl}/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://attacker.example', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(denied.status, 403);
});

test('marks authentication and clearing cookies secure when HTTPS is configured', async () => {
  const httpsOrigin = 'https://app.example.test';
  const secureServer = createApp(undefined, createAuthService(identity, workspaces, sessions), httpsOrigin, undefined, 'true')
    .listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => secureServer.once('listening', resolve));
  try {
    const port = (secureServer.address() as AddressInfo).port;
    const url = `http://127.0.0.1:${port}/api/auth`;
    const login = await fetch(`${url}/login`, {
      method: 'POST', headers: { Origin: httpsOrigin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
      body: JSON.stringify({ email: user.email, password: 'valid-password' }),
    });
    assert.equal(login.status, 200);
    const cookies = login.headers.getSetCookie();
    assert.equal(cookies.length, 3);
    assert.ok(cookies.every((cookie) => cookie.includes('Secure') && cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict')));
    const logout = await fetch(`${url}/logout`, {
      method: 'POST',
      headers: { Origin: httpsOrigin, Cookie: cookies.find((cookie) => cookie.startsWith('strataflow_session='))!.split(';')[0]!, 'X-StrataFlow-Request': '1' },
    });
    assert.equal(logout.status, 204);
    assert.ok(logout.headers.getSetCookie().every((cookie) => cookie.includes('Secure')));
  } finally {
    await new Promise<void>((resolve, reject) => secureServer.close((error) => error ? reject(error) : resolve()));
  }
  assert.throws(() => createApp(undefined, undefined, origin, undefined, 'true'), /requires an HTTPS CLIENT_ORIGIN/);
  assert.throws(() => createApp(undefined, undefined, httpsOrigin, undefined, 'invalid'), /must be true or false/);
});

test('login, verified workspace setup, refresh, and logout', async () => {
  const login = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ email: user.email, password: 'valid-password' }),
  });
  assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie();
  assert.equal(cookies.length, 3);
  assert.ok(cookies.every((cookie) => cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict')));
  const cookieHeader = cookies.find((cookie) => cookie.startsWith('strataflow_session='))!.split(';')[0]!;
  assert.doesNotMatch(cookieHeader, /access-token|refresh-token/);
  assert.deepEqual(await login.json(), { user });

  const beforeSetup = await fetch(`${baseUrl}/me`, { headers: { Cookie: cookieHeader } });
  assert.deepEqual(await beforeSetup.json(), { user, workspaces: [], needsWorkspace: true });

  const setup = await fetch(`${baseUrl}/workspace`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ name: ' My workspace ' }),
  });
  assert.equal(setup.status, 201);
  assert.deepEqual(await setup.json(), {
    workspace: { id: 'workspace-id', name: 'My workspace', role: 'ADMIN' },
  });

  const afterSetup = await fetch(`${baseUrl}/me`, { headers: { Cookie: cookieHeader } });
  assert.deepEqual(await afterSetup.json(), { user, workspaces: [membership], needsWorkspace: false });

  const refresh = await fetch(`${baseUrl}/refresh`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader, 'X-StrataFlow-Request': '1' },
  });
  assert.equal(refresh.status, 200);
  assert.equal(refresh.headers.getSetCookie().length, 0);

  const logout = await fetch(`${baseUrl}/logout`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader, 'X-StrataFlow-Request': '1' },
  });
  assert.equal(logout.status, 204);
  assert.equal(loggedOut, true);
  assert.equal(logout.headers.getSetCookie().length, 3);
  assert.ok(logout.headers.getSetCookie().every((cookie) => cookie.includes('Expires=')));
  assert.equal((await fetch(`${baseUrl}/me`, { headers: { Cookie: cookieHeader } })).status, 401);
});

test('workspace setup requires an authenticated user', async () => {
  const response = await fetch(`${baseUrl}/workspace`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' },
    body: JSON.stringify({ name: 'Unauthorized' }),
  });
  assert.equal(response.status, 401);
});

test('lists and revokes another device without ending the current session', async () => {
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  const login = async () => {
    const response = await fetch(`${baseUrl}/login`, {
      method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
    });
    assert.equal(response.status, 200);
    return response.headers.getSetCookie().find((cookie) => cookie.startsWith('strataflow_session='))!.split(';')[0]!;
  };
  const currentCookie = await login();
  const otherCookie = await login();
  const listing = await fetch(`${baseUrl}/sessions`, { headers: { Cookie: currentCookie } });
  assert.equal(listing.status, 200);
  const body: { sessions: { id: string; current: boolean }[] } = await listing.json();
  const current = body.sessions.find((item) => item.current);
  const other = body.sessions.find((item) => !item.current);
  assert.ok(current);
  assert.ok(other);
  const revoked = await fetch(`${baseUrl}/sessions/${other.id}`, {
    method: 'DELETE', headers: { ...headers, Cookie: currentCookie },
  });
  assert.equal(revoked.status, 204);
  assert.equal((await fetch(`${baseUrl}/me`, { headers: { Cookie: otherCookie } })).status, 401);
  assert.equal((await fetch(`${baseUrl}/me`, { headers: { Cookie: currentCookie } })).status, 200);
});

test('password recovery revokes existing application sessions', async () => {
  const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  const login = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
  });
  const cookie = login.headers.getSetCookie().find((value) => value.startsWith('strataflow_session='))!.split(';')[0]!;
  const reset = await fetch(`${baseUrl}/reset-password`, {
    method: 'POST', headers, body: JSON.stringify({ tokenHash: 'valid-hash', password: 'new-password' }),
  });
  assert.equal(reset.status, 200);
  assert.equal((await fetch(`${baseUrl}/me`, { headers: { Cookie: cookie } })).status, 401);
});
