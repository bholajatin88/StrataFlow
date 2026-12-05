import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import type { Ticket } from '@prisma/client';
import { createApp } from '../src/app.ts';
import { HttpError } from '../src/errors/http-error.ts';
import type { WorkspaceRepository } from '../src/repositories/workspaces.ts';
import type { TicketRepository } from '../src/repositories/tickets.ts';
import { createAuthService } from '../src/services/auth.ts';
import type { IdentityProvider } from '../src/services/identity.ts';
import type { SessionService } from '../src/services/sessions.ts';
import { createTicketService } from '../src/services/tickets.ts';

const origin = 'http://127.0.0.1:4200';
const cookieA = 'strataflow_session=token-a';
const cookieB = 'strataflow_session=token-b';
const cookieAdminA = 'strataflow_session=token-admin-a';
const mutationActors: string[] = [];
const records: Ticket[] = [{
  id: 'ticket-b', workspaceId: 'workspace-b', title: 'Private ticket',
  description: 'Private', status: 'OPEN', priority: 'MEDIUM',
  createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'),
}];

const identity: IdentityProvider = {
  async register() { throw new Error('Not used in this test.'); },
  async resendVerification() { throw new Error('Not used in this test.'); },
  async verifyEmail() { throw new Error('Not used in this test.'); },
  async requestPasswordReset() { throw new Error('Not used in this test.'); },
  async resetPassword() { throw new Error('Not used in this test.'); },
  async login() { throw new Error('Not used in this test.'); },
  async getUser(token) {
    if (token === 'token-a') return { id: 'user-a', email: 'a@example.com' };
    if (token === 'token-b') return { id: 'user-b', email: 'b@example.com' };
    if (token === 'token-admin-a') return { id: 'admin-a', email: 'admin@example.com' };
    throw new HttpError(401, 'Invalid session.');
  },
  async refresh() { throw new Error('Not used in this test.'); },
  async logout() { throw new Error('Not used in this test.'); },
};

const sessions: SessionService = {
  async authenticate(token) { return { user: await identity.getUser(token), sessionId: token }; },
  async create() { throw new Error('Not used in this test.'); },
  async list() { throw new Error('Not used in this test.'); },
  async revoke() { throw new Error('Not used in this test.'); },
  async logout() { throw new Error('Not used in this test.'); },
  async revokeAll() { throw new Error('Not used in this test.'); },
};

const workspaces: WorkspaceRepository = {
  async list(userId) {
    if (userId === 'user-a') return [{ id: 'workspace-a', name: 'A', role: 'MEMBER' }];
    if (userId === 'admin-a') return [{ id: 'workspace-a', name: 'A', role: 'ADMIN' }];
    return [{ id: 'workspace-b', name: 'B', role: 'ADMIN' }];
  },
  async createFirst() { throw new Error('Not used in this test.'); },
};

const tickets: TicketRepository = {
  async list(workspaceId, page, limit) {
    return records.filter((ticket) => ticket.workspaceId === workspaceId).slice((page - 1) * limit, page * limit + 1);
  },
  async get(workspaceId, id) {
    return records.find((ticket) => ticket.workspaceId === workspaceId && ticket.id === id) ?? null;
  },
  async create(workspaceId, input, actorIdentityId) {
    mutationActors.push(actorIdentityId);
    const ticket: Ticket = {
      id: 'ticket-a', workspaceId, title: input.title, description: input.description,
      priority: input.priority ?? 'MEDIUM', status: input.status ?? 'OPEN',
      createdAt: new Date('2026-01-01T00:00:00Z'), updatedAt: new Date('2026-01-01T00:00:00Z'),
    };
    records.push(ticket);
    return ticket;
  },
  async update(workspaceId, id, input, actorIdentityId) {
    mutationActors.push(actorIdentityId);
    const ticket = records.find((item) => item.workspaceId === workspaceId && item.id === id);
    if (!ticket) return null;
    if (input.title !== undefined) ticket.title = input.title;
    if (input.description !== undefined) ticket.description = input.description;
    if (input.status !== undefined) ticket.status = input.status;
    if (input.priority !== undefined) ticket.priority = input.priority;
    return ticket;
  },
  async remove(workspaceId, id, actorIdentityId) {
    mutationActors.push(actorIdentityId);
    const index = records.findIndex((ticket) => ticket.workspaceId === workspaceId && ticket.id === id);
    if (index < 0) return false;
    records.splice(index, 1);
    return true;
  },
};

let server: Server;
let baseUrl: string;

before(async () => {
  server = createApp(undefined, createAuthService(identity, workspaces, sessions), origin, createTicketService(tickets))
    .listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/workspaces`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('requires authentication and workspace membership', async () => {
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/workspace-b/tickets`, { headers: { Cookie: cookieA } })).status, 404);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets`, { headers: { Cookie: 'strataflow_session=bad' } })).status, 401);
});

test('members can create, list and update, while only admins can delete', async () => {
  mutationActors.length = 0;
  const headers = { Origin: origin, Cookie: cookieA, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  const created = await fetch(`${baseUrl}/workspace-a/tickets`, {
    method: 'POST', headers, body: JSON.stringify({ title: ' Issue ', description: 'Details' }),
  });
  assert.equal(created.status, 201);
  const result = await created.json();
  assert.equal(result.ticket.title, 'Issue');
  assert.equal(result.ticket.workspaceId, 'workspace-a');

  const list = await fetch(`${baseUrl}/workspace-a/tickets?page=1&limit=1`, { headers: { Cookie: cookieA } });
  const listed = await list.json();
  assert.equal(list.status, 200);
  assert.equal(listed.tickets.length, 1);
  assert.equal(listed.page, 1);
  assert.equal(listed.limit, 1);
  assert.equal(listed.hasNextPage, false);

  const updated = await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, {
    method: 'PATCH', headers, body: JSON.stringify({ status: 'RESOLVED' }),
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).ticket.status, 'RESOLVED');
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, { headers: { Cookie: cookieA } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, {
    method: 'DELETE', headers,
  })).status, 403);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, {
    method: 'DELETE', headers: { Origin: origin, Cookie: cookieAdminA },
  })).status, 403);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, { headers: { Cookie: cookieA } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, {
    method: 'DELETE', headers: { ...headers, Cookie: cookieAdminA },
  })).status, 204);
  assert.deepEqual(mutationActors, ['user-a', 'user-a', 'admin-a']);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets/ticket-a`, { headers: { Cookie: cookieA } })).status, 404);
});

test('ticket IDs cannot cross workspace boundaries', async () => {
  const headers = { Origin: origin, Cookie: cookieA, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    const response = await fetch(`${baseUrl}/workspace-a/tickets/ticket-b`, {
      method, headers, ...(method === 'PATCH' ? { body: JSON.stringify({ title: 'Changed' }) } : {}),
    });
    assert.equal(response.status, method === 'DELETE' ? 403 : 404);
  }
  const own = await fetch(`${baseUrl}/workspace-b/tickets/ticket-b`, { headers: { Cookie: cookieB } });
  assert.equal((await own.json()).ticket.title, 'Private ticket');
});

test('reports whether the next page exists without returning extra tickets', async () => {
  const start = records.length;
  records.push(
    { ...records[0]!, id: 'page-test-1', workspaceId: 'workspace-a' },
    { ...records[0]!, id: 'page-test-2', workspaceId: 'workspace-a' },
  );
  try {
    const headers = { Cookie: cookieA };
    const first = await fetch(`${baseUrl}/workspace-a/tickets?page=1&limit=1`, { headers });
    const firstPage = await first.json();
    assert.equal(firstPage.tickets.length, 1);
    assert.equal(firstPage.tickets[0].id, 'page-test-1');
    assert.equal(firstPage.hasNextPage, true);
    const last = await fetch(`${baseUrl}/workspace-a/tickets?page=2&limit=1`, { headers });
    const lastPage = await last.json();
    assert.equal(lastPage.tickets.length, 1);
    assert.equal(lastPage.tickets[0].id, 'page-test-2');
    assert.equal(lastPage.hasNextPage, false);
  } finally {
    records.splice(start, 2);
  }
});

test('rejects invalid input and untrusted origins', async () => {
  const headers = { Origin: origin, Cookie: cookieA, 'Content-Type': 'application/json', 'X-StrataFlow-Request': '1' };
  for (const body of [
    { title: '', description: 'Details' },
    { title: 'Valid', description: 'Details', workspaceId: 'workspace-b' },
  ]) {
    const response = await fetch(`${baseUrl}/workspace-a/tickets`, {
      method: 'POST', headers, body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets?limit=101`, { headers })).status, 400);
  assert.equal((await fetch(`${baseUrl}/workspace-a/tickets`, {
    method: 'POST', headers: { ...headers, Origin: 'http://attacker.example' },
    body: JSON.stringify({ title: 'Valid', description: 'Details' }),
  })).status, 403);
});
