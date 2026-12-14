import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectHomeVariant, sourcesByTrouble, idleSteps,
  parseDeadLetters, reasonCounts, parseDataQuality, qualityExpectations,
  parseConsumerLag, parseRecovery, parseSourceWindows,
} from '../src/workspace.ts';

const source = (over = {}) => ({
  id: over.id ?? 's1', adapter: 'wikimedia.recentchange', name: over.name ?? 'Wikimedia',
  state: over.state ?? 'inactive', lastError: over.lastError ?? null,
  recordsIngested: over.recordsIngested ?? 0, lastEventAt: over.lastEventAt ?? null, config: {},
});

test('home variant is idle for an empty workspace, never green', () => {
  assert.equal(selectHomeVariant({ sources: [], dataMode: 'idle', processed: false }), 'idle');
});

test('home variant is idle when sources exist but none is collecting', () => {
  assert.equal(selectHomeVariant({ sources: [source()], dataMode: 'idle', processed: false }), 'idle');
});

test('home variant is active when a source is running', () => {
  assert.equal(selectHomeVariant({ sources: [source({ state: 'running', recordsIngested: 12 })], dataMode: 'live' }), 'active');
});

test('home variant is active when only stored records exist', () => {
  assert.equal(selectHomeVariant({ sources: [], dataMode: 'idle', processed: true }), 'active');
});

test('home variant is failure whenever any source failed, and failed sorts first', () => {
  const failed = source({ id: 'f', state: 'failed', lastError: 'upstream refused' });
  const running = source({ id: 'r', state: 'running' });
  assert.equal(selectHomeVariant({ sources: [running, failed], dataMode: 'live' }), 'failure');
  assert.deepEqual(sourcesByTrouble([running, failed]).map(s => s.id), ['f', 'r']);
});

test('failure beats active so a failure never reads as healthy', () => {
  assert.equal(selectHomeVariant({ sources: [source({ state: 'failed' }), source({ id: 'r', state: 'running' })], dataMode: 'live' }), 'failure');
});

test('idle steps change after a source exists', () => {
  assert.deepEqual(idleSteps([]).map(s => s.key), ['add', 'validate', 'start']);
  assert.deepEqual(idleSteps([source()]).map(s => s.key), ['validate', 'start']);
});

test('dead letters keep counts as numbers and null for absent fields', () => {
  const parsed = parseDeadLetters({ entries: [{ topic: 't', partition: 1, offset: 9, source: 's', reason: 'bad_schema', digest: 'abc' }], total: 1, returned: 1, limitations: ['local only'] });
  assert.equal(parsed.total, 1);
  assert.equal(parsed.entries[0].reason, 'bad_schema');
  assert.deepEqual(reasonCounts(parsed.entries), [{ reason: 'bad_schema', count: 1 }]);
});

test('dead letters total is null when the endpoint omits it', () => {
  assert.equal(parseDeadLetters({ entries: [] }).total, null);
});

test('data quality maps counters and decides expectations only from them', () => {
  const q = parseDataQuality({ source: 'usgs', total_events: 100, quarantined_total: 0, quarantine_reasons: { bad: 2 }, consumer_consecutive_retriable: 0, consumer_total_retriable: 5 });
  const [quarantine, streak] = qualityExpectations(q);
  assert.equal(quarantine.pass, true);
  assert.equal(streak.pass, true);
  assert.equal(q.totalRetriable, 5);
  assert.deepEqual(q.reasons, [{ reason: 'bad', count: 2 }]);
});

test('a missing counter makes an expectation not measured, not passing', () => {
  const q = parseDataQuality({ source: 'usgs' });
  assert.equal(q.quarantinedTotal, null);
  assert.equal(qualityExpectations(q).every(e => e.pass === null), true);
});

test('consumer lag and recovery report unavailability honestly', () => {
  const lag = parseConsumerLag({ available: false, reason: 'no consumer lag evidence configured' });
  assert.equal(lag.available, false);
  assert.match(lag.reason, /no consumer lag evidence/);
  const recovery = parseRecovery({ available: false, reason: 'no recovery evidence configured' });
  assert.equal(recovery.available, false);
});

test('consumer lag keeps partition fields it receives', () => {
  const lag = parseConsumerLag({ available: true, basis: 'recorded', group: 'g', partitions: [{ partition: 0, lag: 3, committed_offset: 10 }], observed_at: '2026-12-14T00:00:00Z' });
  assert.equal(lag.available, true);
  assert.equal(lag.partitions[0].lag, 3);
  assert.equal(lag.observedAt, '2026-12-14T00:00:00Z');
});

test('source windows parse and reject bad rows', () => {
  assert.deepEqual(parseSourceWindows({ windows: [{ minute: '2026-12-14T10:00:00Z', count: 4 }] }), [{ minute: '2026-12-14T10:00:00Z', count: 4 }]);
  assert.throws(() => parseSourceWindows({ windows: [{ minute: 'x', count: -1 }] }));
});
