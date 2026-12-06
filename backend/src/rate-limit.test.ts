// Tests for rate-limit.ts: the small in-memory "at most N per hour" counter. Plain functions, so
// these call it directly (no server, no database). They pass the time in, so nothing has to wait.
// run them:   cd backend  &&  npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MINUTE, forgetLimits, limit } from './rate-limit.js';

beforeEach(() => forgetLimits());

test('limit: lets max through, then says no until the oldest one is an hour old', () => {
  const start = 1_000_000_000;
  for (let i = 0; i < 3; i++) assert.equal(limit('post:a', 3, HOUR, start + i * MINUTE), true, `try ${i + 1}`);
  assert.equal(limit('post:a', 3, HOUR, start + 10 * MINUTE), false);
  // a "no" isn't counted: an hour after the FIRST one, one place is free again
  assert.equal(limit('post:a', 3, HOUR, start + HOUR + 1), true);
  assert.equal(limit('post:a', 3, HOUR, start + HOUR + 2), false);
});

test('limit: each key counts on its own (another account, or another action)', () => {
  const now = 2_000_000_000;
  assert.equal(limit('post:a', 1, HOUR, now), true);
  assert.equal(limit('post:a', 1, HOUR, now), false);
  assert.equal(limit('post:b', 1, HOUR, now), true);
  assert.equal(limit('report:a', 1, HOUR, now), true);
});

test('forgetLimits: starts everyone over (like a server restart)', () => {
  const now = 3_000_000_000;
  assert.equal(limit('post:a', 1, HOUR, now), true);
  assert.equal(limit('post:a', 1, HOUR, now), false);
  forgetLimits();
  assert.equal(limit('post:a', 1, HOUR, now), true);
});
