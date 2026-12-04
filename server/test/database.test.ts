import assert from 'node:assert/strict';
import { test } from 'node:test';
import { database } from '../src/config/database.ts';

test('requires a database URL before creating the client', () => {
  const previous = process.env['DATABASE_URL'];
  delete process.env['DATABASE_URL'];
  try {
    assert.throws(() => database(), /DATABASE_URL must be configured/);
  } finally {
    if (previous !== undefined) process.env['DATABASE_URL'] = previous;
  }
});

test('creates a Prisma client with the PostgreSQL adapter', async () => {
  const previous = process.env['DATABASE_URL'];
  process.env['DATABASE_URL'] = 'postgresql://user:password@localhost:5432/strataflow';
  try {
    const client = database();
    assert.ok(client);
    await client.$disconnect();
  } finally {
    if (previous === undefined) delete process.env['DATABASE_URL'];
    else process.env['DATABASE_URL'] = previous;
  }
});
