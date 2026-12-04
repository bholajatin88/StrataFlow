import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mock, test } from 'node:test';
import { createClient } from '@supabase/supabase-js';
import { seedDemo } from '../src/seed/demo.ts';

test('requires development confirmation and validates seed settings before connecting', () => {
  for (const [env, message] of [
    [{ NODE_ENV: 'production', SEED_DEMO_CONFIRM: 'yes' }, /development only/],
    [{}, /SEED_DEMO_CONFIRM=yes/],
    [{
      SEED_DEMO_CONFIRM: 'yes',
      SUPABASE_URL: 'https://auth.example.test',
      SEED_SUPABASE_SECRET_KEY: 'test-key',
      SEED_DEMO_PASSWORD: 'short',
    }, /SEED_DEMO_PASSWORD/],
    [{
      SEED_DEMO_CONFIRM: 'yes',
      SUPABASE_URL: 'https://auth.example.test',
      SEED_SUPABASE_SECRET_KEY: 'test-key',
      SEED_DEMO_PASSWORD: 'test-password-123',
      SEED_DEMO_EMAIL: 'not-an-email',
    }, /SEED_DEMO_EMAIL/],
  ] as const) {
    const result = spawnSync(process.execPath, ['src/seed.ts'], { env, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
  }
});

test('creates repeatable demo accounts and workspace data without overwriting edits', async () => {
  const providerUsers = new Map();
  const users = new Map();
  const workspaces = new Map();
  const members = new Map();
  const tickets = new Map();
  const fetchMock = mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (init?.method === 'GET') {
      const user = providerUsers.get(url.pathname.split('/').pop());
      return user ? Response.json(user) : Response.json({ msg: 'User not found', error_code: 'user_not_found' }, { status: 404 });
    }
    assert.equal(init?.method, 'POST');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.password, 'test-password-123');
    assert.equal(body.email_confirm, true);
    const user = { id: body.id, email: body.email, email_confirmed_at: '2026-01-01', app_metadata: body.app_metadata };
    providerUsers.set(user.id, user);
    return Response.json(user);
  });
  const tx = {
    user: {
      findUnique: async ({ where }) => users.get(where.id) ?? null,
      upsert: async ({ where, create }) => { if (!users.has(where.id)) users.set(where.id, { ...create }); },
    },
    workspace: {
      findUnique: async ({ where, include }) => {
        const workspace = workspaces.get(where.id);
        const member = members.get(`${where.id}:${include.members.where.userId}`);
        return workspace ? { ...workspace, members: member?.role === 'ADMIN' ? [member] : [] } : null;
      },
      create: async ({ data }) => {
        workspaces.set(data.id, { id: data.id, name: data.name });
        members.set(`${data.id}:${data.members.create.userId}`, data.members.create);
      },
    },
    workspaceMember: {
      createMany: async ({ data }) => {
        for (const member of data) {
          const key = `${member.workspaceId}:${member.userId}`;
          if (!members.has(key)) members.set(key, member);
        }
      },
    },
    ticket: {
      findMany: async ({ where }) => where.id.in.map((id) => tickets.get(id)).filter(Boolean),
      createMany: async ({ data }) => {
        for (const ticket of data) if (!tickets.has(ticket.id)) tickets.set(ticket.id, { ...ticket });
      },
    },
  };
  const prisma = { $transaction: async (run) => run(tx) };
  const admin = createClient('https://auth.example.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
  }).auth.admin;

  try {
    await seedDemo(admin, prisma, 'test-password-123', 'demo@example.com');
    assert.equal(providerUsers.size, 10);
    assert.equal([...providerUsers.values()][0].email, 'demo+strataflow-demo-1@example.com');
    assert.equal(users.size, 10);
    assert.equal(workspaces.size, 5);
    assert.equal(members.size, 20);
    assert.equal([...members.values()].filter((member) => member.role === 'ADMIN').length, 5);
    assert.equal(tickets.size, 100);
    assert.equal(new Set([...tickets.values()].map((ticket) => ticket.status)).size, 3);
    assert.equal(new Set([...tickets.values()].map((ticket) => ticket.priority)).size, 4);
    const edited = tickets.get('strataflow-demo-ticket-1-1');
    edited.title = 'My edited ticket';
    await seedDemo(admin, prisma, 'different-password-123', 'demo@example.com');
    assert.equal(providerUsers.size, 10);
    assert.equal(tickets.size, 100);
    assert.equal(edited.title, 'My edited ticket');

    edited.workspaceId = 'unrelated-workspace';
    await assert.rejects(seedDemo(admin, prisma, 'test-password-123', 'demo@example.com'), /conflicts with an existing ticket/);
    edited.workspaceId = 'strataflow-demo-workspace-1';

    const first = providerUsers.values().next().value;
    first.app_metadata = {};
    await assert.rejects(seedDemo(admin, prisma, 'test-password-123', 'demo@example.com'), /conflicts with an existing Supabase account/);
  } finally {
    fetchMock.mock.restore();
  }
});
