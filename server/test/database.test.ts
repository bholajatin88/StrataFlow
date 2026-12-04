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
