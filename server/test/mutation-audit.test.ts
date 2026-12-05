import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { Prisma } from '@prisma/client';
import { database } from '../src/config/database.ts';
import { ticketRepository } from '../src/repositories/tickets.ts';
import { workspaceRepository } from '../src/repositories/workspaces.ts';
import { deleteExpiredAuditBatch, startAuditRetention } from '../src/services/audit-retention.ts';

const previous = process.env['DATABASE_URL'];
process.env['DATABASE_URL'] = 'postgresql://user:password@localhost:5432/strataflow';
const client = database();
if (previous === undefined) delete process.env['DATABASE_URL'];
else process.env['DATABASE_URL'] = previous;

const transaction = mock.fn(async (operation) => {
  if (typeof operation !== 'function') throw new Error('Expected an interactive transaction.');
  return operation(client);
});
const audit = mock.fn(async () => ({
  id: 'audit-1', action: 'test', outcome: 'SUCCESS' as const, actorIdentityId: null,
  workspaceId: null, targetType: null, targetId: null, createdAt: new Date(),
}));
const ticket = {
  id: 'ticket-1', workspaceId: 'workspace-1', title: 'Private title',
  description: 'Private description', status: 'OPEN' as const, priority: 'MEDIUM' as const,
  createdAt: new Date(), updatedAt: new Date(),
};
const update = mock.fn(async () => ticket);
const findExpired = mock.fn(async () => [{ id: 'expired-1' }]);
const deleteExpired = mock.fn(async () => ({ count: 1 }));
client.$transaction = transaction;
client.auditEvent.create = audit;
client.auditEvent.findMany = findExpired;
client.auditEvent.deleteMany = deleteExpired;
client.ticket.create = mock.fn(async () => ticket);
client.ticket.update = update;
client.ticket.delete = mock.fn(async () => ticket);
client.workspace.create = mock.fn(async () => ({ id: 'workspace-1', name: 'Private name', createdAt: new Date() }));

after(async () => {
  mock.restoreAll();
  await client.$disconnect();
});

test('records actor and target for workspace and ticket mutations without content', async () => {
  audit.mock.resetCalls();
  transaction.mock.resetCalls();
  await workspaceRepository.createFirst({ id: 'user-1', email: 'user@example.com' }, 'Private name');
  await ticketRepository.create('workspace-1', { title: ticket.title, description: ticket.description }, 'user-1');
  await ticketRepository.update('workspace-1', ticket.id, { title: 'Changed' }, 'user-1');
  await ticketRepository.remove('workspace-1', ticket.id, 'user-1');

  assert.equal(transaction.mock.callCount(), 4);
  assert.deepEqual(audit.mock.calls.map((call) => call.arguments[0]), [
    { data: { action: 'workspace.create', outcome: 'SUCCESS', actorIdentityId: 'user-1', workspaceId: 'workspace-1', targetType: 'workspace', targetId: 'workspace-1' } },
    ...['create', 'update', 'delete'].map((action) => ({
      data: { action: `ticket.${action}`, outcome: 'SUCCESS', actorIdentityId: 'user-1', workspaceId: 'workspace-1', targetType: 'ticket', targetId: 'ticket-1' },
    })),
  ]);
});

test('propagates audit failures rather than returning success', async () => {
  const failure = new Error('Audit unavailable');
  audit.mock.mockImplementationOnce(async () => { throw failure; });
  await assert.rejects(ticketRepository.create('workspace-1', { title: ticket.title, description: ticket.description }, 'user-1'), failure);
});

test('does not audit a missing ticket mutation', async () => {
  audit.mock.resetCalls();
  update.mock.mockImplementationOnce(async () => {
    throw new Prisma.PrismaClientKnownRequestError('Not found', { code: 'P2025', clientVersion: 'test' });
  });
  assert.equal(await ticketRepository.update('workspace-1', 'missing', { title: 'Changed' }, 'user-1'), null);
  assert.equal(audit.mock.callCount(), 0);
});

test('only selects and deletes audit records older than 90 days in bounded batches', async () => {
  const now = new Date('2026-12-05T00:00:00Z');
  const cutoff = new Date('2026-09-06T00:00:00Z');
  assert.equal(await deleteExpiredAuditBatch(now), false);
  assert.deepEqual(findExpired.mock.calls.at(-1)?.arguments[0], {
    where: { createdAt: { lt: cutoff } }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 1000,
  });
  assert.deepEqual(deleteExpired.mock.calls.at(-1)?.arguments[0], {
    where: { id: { in: ['expired-1'] }, createdAt: { lt: cutoff } },
  });
  findExpired.mock.mockImplementationOnce(async () => Array.from({ length: 1000 }, (_, i) => ({ id: `${i}` })));
  assert.equal(await deleteExpiredAuditBatch(now), true);
});

test('surfaces retention cleanup failures', async () => {
  findExpired.mock.mockImplementationOnce(async () => { throw new Error('Database unavailable'); });
  await assert.rejects(deleteExpiredAuditBatch(new Date()), /Database unavailable/);
});

test('logs cleanup errors and retries after one hour', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const log = t.mock.method(console, 'error', () => {});
  findExpired.mock.resetCalls();
  findExpired.mock.mockImplementationOnce(async () => { throw new Error('secret database detail'); });
  startAuditRetention();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(log.mock.calls[0]?.arguments[0], 'Audit retention cleanup failed: Error.');
  t.mock.timers.tick(60 * 60 * 1000 - 1);
  assert.equal(findExpired.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(findExpired.mock.callCount(), 2);
});
