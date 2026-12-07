import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOperations, reconnectSource, sourceState, TONE_GLYPH, TONE_WORD } from '../src/operations.ts';

const INGEST = {
  schema: 'livelens.ingest-control/1', data_mode: 'live', data_mode_source: 'derived',
  broker: { reachable: true, scope: 'broker metadata only', checked_at: '2026-12-07T10:00:00.000Z' },
  topic: { name: 'livelens.bronze.raw.v1', present: true },
  registry: { reachable: true, checked_at: '2026-12-07T10:00:00.000Z' },
  consumer: { running: true, reason: null, last_heartbeat_at: '2026-12-07T10:00:01.000Z' },
  sources: [{ id: 'abc', kind: 'wikimedia.recentchange', state: 'running', records_ingested: 4, lag: null }],
  provisioning: { registry_ready: true, topic_ready: true, detail: 'broker reachable; Bronze topic present' },
  generated_at: '2026-12-07T10:00:02.000Z',
};
const SOURCES = {
  schema: 'livelens.ingest-control/1',
  sources: [
    { id: 'abc', kind: 'wikimedia.recentchange', enabled: true, config_summary: { endpoint: 'x' }, state: 'running', last_error: null, records_ingested: 4, last_event_at: '2026-12-07T10:00:01.500Z', created_at: '2026-12-07T09:00:00.000Z', updated_at: '2026-12-07T09:00:00.000Z' },
    { id: 'def', kind: 'usgs.earthquake.summary', enabled: true, config_summary: {}, state: 'failed', last_error: 'HTTP 500 from upstream', records_ingested: 0, last_event_at: null, created_at: '2026-12-07T09:00:00.000Z', updated_at: '2026-12-07T10:00:00.000Z' },
    { id: 'ghi', kind: 'upload.csv', enabled: true, config_summary: {}, state: 'paused', last_error: null, records_ingested: 12, last_event_at: '2026-12-07T09:30:00.000Z', created_at: '2026-12-07T09:00:00.000Z', updated_at: '2026-12-07T09:30:00.000Z' },
    { id: 'jkl', kind: 'wikimedia.recentchange', enabled: true, config_summary: {}, state: 'unknown', last_error: null, records_ingested: 0, last_event_at: null, created_at: '2026-12-07T09:00:00.000Z', updated_at: '2026-12-07T09:00:00.000Z' },
  ],
};

test('maps every source lifecycle state to a distinct tone and word', () => {
  assert.deepEqual(sourceState('running'), { tone: 'healthy', word: 'Running' });
  assert.deepEqual(sourceState('connecting'), { tone: 'degraded', word: 'Connecting' });
  assert.deepEqual(sourceState('failed'), { tone: 'failed', word: 'Failed' });
  assert.deepEqual(sourceState('paused'), { tone: 'inactive', word: 'Paused' });
  assert.deepEqual(sourceState('inactive'), { tone: 'inactive', word: 'Inactive' });
  assert.deepEqual(sourceState('unknown'), { tone: 'unknown', word: 'Unknown' });
  assert.deepEqual(sourceState('future'), { tone: 'unknown', word: 'Unknown' });
  for (const tone of ['degraded', 'failed', 'inactive', 'unknown']) {
    assert.ok(TONE_WORD[tone] && TONE_GLYPH[tone], `${tone} has text and an icon`);
  }
  assert.equal(new Set(['degraded', 'failed', 'inactive', 'unknown'].map(t => TONE_GLYPH[t])).size, 4, 'four distinct glyphs');
});

test('parses operations, joins lag and surfaces diagnostics', () => {
  const ops = parseOperations(INGEST, SOURCES);
  assert.equal(ops.dataMode, 'live');
  assert.equal(ops.sources.length, 4);
  const byId = Object.fromEntries(ops.sources.map(s => [s.id, s]));
  assert.equal(byId.abc.tone, 'healthy');
  assert.equal(byId.def.tone, 'failed');
  assert.equal(byId.def.lastError, 'HTTP 500 from upstream');
  assert.equal(byId.ghi.tone, 'inactive');
  assert.equal(byId.jkl.tone, 'unknown');
  assert.equal(byId.abc.lagMeasured, false, 'null lag is not a number');
  assert.equal(byId.abc.lagSeconds, null);
  assert.ok(ops.diagnostics.some(d => d.component === byId.def.label && d.error === 'HTTP 500 from upstream'));
  assert.equal(ops.counts.failed, 1);
  assert.equal(ops.counts.inactive, 1);
  assert.equal(ops.counts.unknown, 1);
  assert.equal(ops.counts.healthy, 1);
});

test('broker, topic, registry and consumer map readiness honestly', () => {
  const missingTopic = parseOperations({ ...INGEST, topic: { name: 'livelens.bronze.raw.v1', present: false },
    provisioning: { registry_ready: true, topic_ready: false, detail: 'broker reachable; Bronze topic missing' } }, { schema: 'livelens.ingest-control/1', sources: [] });
  assert.equal(missingTopic.components.find(c => c.id === 'broker').tone, 'degraded');
  assert.equal(missingTopic.components.find(c => c.id === 'topic').tone, 'failed');
  assert.equal(missingTopic.components.find(c => c.id === 'provisioning').tone, 'degraded');

  const unknown = parseOperations({ ...INGEST,
    broker: { reachable: null, scope: 'broker probe not configured', checked_at: null },
    registry: { reachable: null, checked_at: null },
    consumer: { running: null, reason: 'projection database not configured', last_heartbeat_at: null } },
  { schema: 'livelens.ingest-control/1', sources: [] });
  assert.equal(unknown.components.find(c => c.id === 'broker').tone, 'unknown');
  assert.equal(unknown.components.find(c => c.id === 'registry').word, 'Not configured');
  assert.equal(unknown.components.find(c => c.id === 'consumer').tone, 'unknown');
  assert.equal(unknown.components.find(c => c.id === 'consumer').reason, 'projection database not configured');

  const down = parseOperations({ ...INGEST,
    broker: { reachable: false, scope: 'broker metadata only', checked_at: '2026-12-07T10:00:00.000Z' },
    registry: { reachable: false, checked_at: '2026-12-07T10:00:00.000Z' },
    consumer: { running: false, reason: null, last_heartbeat_at: '2026-12-07T09:50:00.000Z' } },
  { schema: 'livelens.ingest-control/1', sources: [] });
  assert.equal(down.components.find(c => c.id === 'broker').tone, 'failed');
  assert.equal(down.components.find(c => c.id === 'registry').tone, 'failed');
  assert.equal(down.components.find(c => c.id === 'consumer').tone, 'failed');
});

test('rejects foreign schemas', () => {
  assert.throws(() => parseOperations({ ...INGEST, schema: 'other' }, SOURCES));
  assert.throws(() => parseOperations(INGEST, { schema: 'other', sources: [] }));
});

test('reconnect issues disconnect then start and refuses an unsafe id', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push([String(url), init.method]); return new Response('{}', { status: 200 }); };
  try {
    await reconnectSource('abc123');
    assert.deepEqual(calls, [['/api/sources/abc123/disconnect', 'POST'], ['/api/sources/abc123/start', 'POST']]);
    calls.length = 0;
    await assert.rejects(reconnectSource('../etc/passwd'), /unsafe/);
    assert.equal(calls.length, 0);
  } finally { globalThis.fetch = original; }
});

test('a failed control-plane call surfaces, and it never sends a second action', async () => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async url => { calls.push(String(url)); return new Response('', { status: 409 }); };
  try {
    await assert.rejects(reconnectSource('abc123'), /409/);
    assert.equal(calls.length, 1, 'start is not attempted when disconnect fails');
  } finally { globalThis.fetch = original; }
});

test('a publish batch from /ingest/state is attached to its source, by id', () => {
  const ingest = {
    ...INGEST,
    sources: [{ id: 'ghi', kind: 'upload.csv', state: 'inactive', records_ingested: 12, lag: null,
      publish: { digest: 'c'.repeat(64), stage: 'failed', started_at: '2026-12-07T05:30:00.000Z', stuck_seconds: 1400, stalled: false, acknowledged: 3, total: 10, reason: 'publish stalled for more than 900 s; marked failed' } }],
  };
  const source = parseOperations(ingest, SOURCES).sources.find(s => s.id === 'ghi');
  assert.equal(source.publish.stuckSeconds, 1400);
  assert.equal(source.publish.acknowledged, 3);
  assert.match(source.publish.reason, /stalled/);
  const other = parseOperations(ingest, SOURCES).sources.find(s => s.id === 'abc');
  assert.equal(other.publish, null);
});
