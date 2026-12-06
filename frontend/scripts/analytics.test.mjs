import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAnalytics, parseSourceKinds } from '../src/analytics.ts';

const source = 'wikimedia.recentchange';
const payload = {
  schema: 'livelens.analytics/1',
  source,
  window_minutes: 5,
  supported_window_minutes: [1, 5, 15, 60],
  observed_minutes: 3,
  observed_windows: 1,
  total_events: 15,
  measured_event_rate_per_minute: 5,
  windows: [{ start: '2026-12-05T20:00:00Z', end: '2026-12-05T20:05:00Z', count: 15, observed_minutes: 3 }],
};

test('parses a valid analytics response', () => {
  const parsed = parseAnalytics(payload, source, 5);
  assert.equal(parsed.ratePerMinute, 5);
  assert.equal(parsed.totalEvents, 15);
  assert.equal(parsed.windows[0].count, 15);
});

test('accepts an unknown rate when nothing was observed', () => {
  const empty = { ...payload, observed_minutes: 0, observed_windows: 0, total_events: 0, measured_event_rate_per_minute: null, windows: [] };
  assert.equal(parseAnalytics(empty, source, 5).ratePerMinute, null);
});

test('rejects mismatched source, window and corrupt counts', () => {
  assert.throws(() => parseAnalytics(payload, 'usgs.earthquake.summary', 5));
  assert.throws(() => parseAnalytics(payload, source, 15));
  assert.throws(() => parseAnalytics({ ...payload, schema: 'other' }, source, 5));
  assert.throws(() => parseAnalytics({ ...payload, supported_window_minutes: [1] }, source, 5));
  assert.throws(() => parseAnalytics({ ...payload, total_events: -1 }, source, 5));
  assert.throws(() => parseAnalytics({ ...payload, windows: [{ ...payload.windows[0], start: 'bad' }] }, source, 5));
});

test('lists only configured kinds the projection records, once each', () => {
  const kinds = parseSourceKinds({ sources: [
    { kind: 'usgs.earthquake.summary' }, { kind: 'wikimedia.recentchange' },
    { kind: 'usgs.earthquake.summary' }, { kind: 'generic.url' },
  ] });
  assert.deepEqual(kinds, ['usgs.earthquake.summary', 'wikimedia.recentchange']);
});
