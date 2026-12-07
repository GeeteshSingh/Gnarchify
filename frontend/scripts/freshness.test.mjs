import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewFreshness } from '../src/freshness.ts';

const MINUTE = 60_000;

test('healthy polls but an old view only claim the view has not refreshed', () => {
  const fetchedAt = Date.parse('2026-12-07T09:25:00Z');
  const notice = viewFreshness({
    now: fetchedAt + 2 * MINUTE,
    fetchedAt,
    attemptedAt: fetchedAt,
    failedReason: null,
    staleAfterMs: MINUTE,
  });
  assert.ok(notice);
  assert.equal(notice.kind, 'stale');
  assert.match(notice.text, /has not refreshed since 2026-12-07T09:25:00/);
  assert.doesNotMatch(notice.text, /has not answered/);
  assert.doesNotMatch(notice.text, /unreachable/);
});

test('a real request failure says so and attaches the reason', () => {
  const fetchedAt = Date.parse('2026-12-07T09:25:00Z');
  const attemptedAt = Date.parse('2026-12-07T09:31:00Z');
  const notice = viewFreshness({
    now: attemptedAt,
    fetchedAt,
    attemptedAt,
    failedReason: 'the request timed out',
    staleAfterMs: MINUTE,
  });
  assert.ok(notice);
  assert.equal(notice.kind, 'failed');
  assert.match(notice.text, /request to the API failed/);
  assert.match(notice.text, /the request timed out/);
  assert.match(notice.text, /2026-12-07T09:31:00/);
});

test('a fresh view shows no banner', () => {
  const fetchedAt = Date.parse('2026-12-07T09:25:00Z');
  assert.equal(viewFreshness({ now: fetchedAt + 1000, fetchedAt, attemptedAt: fetchedAt, failedReason: null, staleAfterMs: MINUTE }), null);
});

test('automatic retry backs off and is bounded', async () => {
  const { retryDelayMs } = await import('../src/freshness.ts');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(retryDelayMs), [3000, 6000, 12000, 30000, 30000, 30000]);
});
