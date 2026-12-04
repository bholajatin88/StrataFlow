import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../src/app.ts';
import { HttpError } from '../src/errors/http-error.ts';
import type { WorkspaceMembership, WorkspaceRepository } from '../src/repositories/workspaces.ts';
import { createAuthService } from '../src/services/auth.ts';
import type { Identity, IdentityProvider, IdentitySession } from '../src/services/identity.ts';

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

before(async () => {
  server = createApp(undefined, createAuthService(identity, workspaces), origin).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('registers without starting a session', async () => {
  const response = await fetch(`${baseUrl}/register`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'USER@example.com', password: 'valid-password' }),
  });
  assert.equal(response.status, 202);
  assert.equal(registered, true);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('resends verification with validated email and handles rate limits', async () => {
  const resend = (body: object, suppliedOrigin = origin) => fetch(`${baseUrl}/resend-verification`, {
    method: 'POST',
    headers: { Origin: suppliedOrigin, 'Content-Type': 'application/json' },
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

test('verifies an email code without issuing a session', async () => {
  const response = await fetch(`${baseUrl}/verify-email`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, code: '123456' }),
  });
  assert.equal(response.status, 200);
  assert.equal(verified, true);
  assert.equal(response.headers.get('set-cookie'), null);
  for (const code of ['00123456', '0012345678']) {
    const accepted = await fetch(`${baseUrl}/verify-email`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(accepted.status, 200);
    assert.equal(verifiedCode, code);
  }
  for (const code of ['12345', '12345678901', '12345a']) {
    const invalid = await fetch(`${baseUrl}/verify-email`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: user.email, code }),
    });
    assert.equal(invalid.status, 400);
  }
});

test('rejects invalid credentials and cross-origin state changes', async () => {
  const invalid = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'bad-password' }),
  });
  assert.equal(invalid.status, 401);
  assert.equal(invalid.headers.get('set-cookie'), null);
  for (const suppliedOrigin of ['http://attacker.example', undefined]) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (suppliedOrigin) headers['Origin'] = suppliedOrigin;
    const response = await fetch(`${baseUrl}/login`, {
      method: 'POST', headers, body: JSON.stringify({ email: user.email, password: 'valid-password' }),
    });
    assert.equal(response.status, 403);
  }
});

test('returns a distinct unverified-email response without starting a session', async () => {
  const response = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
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
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  const denied = await fetch(`${baseUrl}/login`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://attacker.example', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(denied.status, 403);
});

test('login, verified workspace setup, refresh, and logout', async () => {
  const login = await fetch(`${baseUrl}/login`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: 'valid-password' }),
  });
  assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((cookie) => cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict')));
  const cookieHeader = cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  assert.deepEqual(await login.json(), { user });

  const beforeSetup = await fetch(`${baseUrl}/me`, { headers: { Cookie: cookieHeader } });
  assert.deepEqual(await beforeSetup.json(), { user, workspaces: [], needsWorkspace: true });

  const setup = await fetch(`${baseUrl}/workspace`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: ' My workspace ' }),
  });
  assert.equal(setup.status, 201);
  assert.deepEqual(await setup.json(), {
    workspace: { id: 'workspace-id', name: 'My workspace', role: 'ADMIN' },
  });

  const afterSetup = await fetch(`${baseUrl}/me`, { headers: { Cookie: cookieHeader } });
  assert.deepEqual(await afterSetup.json(), { user, workspaces: [membership], needsWorkspace: false });

  const refresh = await fetch(`${baseUrl}/refresh`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader },
  });
  assert.equal(refresh.status, 200);
  assert.equal(refresh.headers.getSetCookie().length, 2);

  const logout = await fetch(`${baseUrl}/logout`, {
    method: 'POST', headers: { Origin: origin, Cookie: cookieHeader },
  });
  assert.equal(logout.status, 204);
  assert.equal(loggedOut, true);
  assert.equal(logout.headers.getSetCookie().length, 2);
  assert.ok(logout.headers.getSetCookie().every((cookie) => cookie.includes('Expires=')));
});

test('workspace setup requires an authenticated user', async () => {
  const response = await fetch(`${baseUrl}/workspace`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauthorized' }),
  });
  assert.equal(response.status, 401);
});
