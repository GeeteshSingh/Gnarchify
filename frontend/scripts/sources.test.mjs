import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSourcesApi, parseSources, parseSource, parseValidate, parsePreview,
  sourceActions, stateView, sourceRowSummary, removalCopy, errorView, validateUpload, uploadForm,
  removePath, parseIngestState, MAX_UPLOAD_BYTES,
} from '../src/sources.ts';

function recorded() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method, body: init.body, headers: init.headers });
    const payload = url.endsWith('/validate') ? { ok: true, detail: 'x' } : url.endsWith('/preview') ? { ok: true, records: [] } : { source: { id: 's1', kind: 'wikimedia.recentchange', state: 'inactive' } };
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, api: createSourcesApi(fetchImpl, '/api') };
}

const source = (patch = {}) => ({ id: 's1', kind: 'wikimedia.recentchange', state: 'inactive', last_error: null, records_ingested: null, last_event_at: null, config_summary: {}, ...patch });

test('every control issues exactly the contract request', async () => {
  const { calls, api } = recorded();
  await api.validate('s1');
  await api.preview('s1');
  await api.control('s1', 'start');
  await api.control('s1', 'pause');
  await api.control('s1', 'resume');
  await api.control('s1', 'disconnect');
  assert.deepEqual(calls.map(c => `${c.method} ${c.url}`), [
    'POST /api/sources/s1/validate', 'POST /api/sources/s1/preview',
    'POST /api/sources/s1/start', 'POST /api/sources/s1/pause',
    'POST /api/sources/s1/resume', 'POST /api/sources/s1/disconnect',
  ]);

  const second = recorded();
  await second.api.create({ adapter: 'usgs.earthquake.summary', config: { endpoint: 'https://example.test/feed', poll_interval_seconds: 60 } });
  assert.equal(second.calls[0].method, 'POST');
  assert.equal(second.calls[0].url, '/api/sources');
  assert.deepEqual(JSON.parse(second.calls[0].body), { kind: 'usgs.earthquake.summary', config: { endpoint: 'https://example.test/feed', poll_interval_seconds: 60 }, enabled: true });

  const third = recorded();
  await third.api.update('s1', { endpoint: 'https://example.test/new' });
  assert.equal(third.calls[0].method, 'PATCH');
  assert.equal(third.calls[0].url, '/api/sources/s1');
  assert.deepEqual(JSON.parse(third.calls[0].body), { config: { endpoint: 'https://example.test/new' } });
});

test('remove keeps data by default and purges only when asked', async () => {
  const { calls, api } = recorded();
  await api.remove('s1');
  await api.remove('s1', false);
  await api.remove('s1', true);
  assert.deepEqual(calls.map(c => c.url), ['/api/sources/s1?purge_data=false', '/api/sources/s1?purge_data=false', '/api/sources/s1?purge_data=true']);
  assert.equal(removePath('a/b', false), '/sources/a%2Fb?purge_data=false');
});

test('list accepts a bare array or a wrapper and honours advertised adapters', () => {
  assert.deepEqual(parseSources([source()]).sources.length, 1);
  const wrapped = parseSources({ sources: [source()], adapters: ['wikimedia.recentchange', 'upload.csv', 'nope'] });
  assert.deepEqual(wrapped.adapters, ['wikimedia.recentchange', 'upload.csv']);
  assert.deepEqual(parseSources([source()]).adapters, ['wikimedia.recentchange', 'usgs.earthquake.summary', 'upload.csv']);
  assert.throws(() => parseSources({ nope: true }), /source list/);
});

test('source parsing bounds text and keeps unknown states unknown', () => {
  const parsed = parseSource({ id: 's1', kind: 'mystery', state: 'exploded', last_error: 'bad\nthing', records_ingested: -1, last_event_at: 'not-a-time', config_summary: { endpoint: 'https://x.example/feed', nested: { a: 1 }, n: 1 } });
  assert.equal(parsed.adapter, 'upload.csv');
  assert.equal(parsed.state, 'unknown');
  assert.equal(parsed.name, 'CSV upload · x.example');
  assert.equal(parsed.lastError, 'bad\nthing', 'the adapter tail keeps its lines for the expander');
  assert.equal(parsed.recordsIngested, null);
  assert.equal(parsed.lastEventAt, null);
  assert.deepEqual(parsed.config, { endpoint: 'https://x.example/feed', n: 1 });
  assert.equal(parseSource({ id: 's2', kind: 'usgs.earthquake.summary', state: 'idle' }).state, 'inactive', 'legacy idle maps to inactive');
});

test('validate and preview parse the server result, including failure detail', () => {
  assert.deepEqual(parseValidate({ ok: true, detail: '200 OK' }), { ok: true, detail: '200 OK', samples: [] });
  const failed = parseValidate({ valid: false, error: 'HTTP 503 from feed' });
  assert.equal(failed.ok, false);
  assert.equal(failed.detail, 'HTTP 503 from feed');
  assert.equal(parsePreview({ records: Array.from({ length: 9 }, (_, i) => ({ i })) }).records.length, 5);
  assert.equal(parsePreview({ ok: false, detail: 'upstream 503', records: [] }).ok, false);
  assert.equal(parsePreview({ ok: false, detail: 'upstream 503', records: [] }).detail, 'upstream 503');
});

test('each state renders a distinct word and tone with the server reason', () => {
  const expected = { inactive: ['Inactive', 'unknown'], connecting: ['Connecting', 'degraded'], running: ['Running', 'healthy'], paused: ['Paused', 'unknown'], failed: ['Failed', 'failed'], unknown: ['Unknown', 'unknown'] };
  for (const [state, [word, tone]] of Object.entries(expected)) {
    const view = stateView(parseSource(source({ state })));
    assert.equal(view.word, word, state);
    assert.equal(view.tone, tone, state);
  }
  assert.match(stateView(parseSource(source({ state: 'failed', last_error: 'feed timeout' }))).reason, /feed timeout/);
  assert.match(stateView(parseSource(source({ state: 'running' }))).reason, /confirmed by the API/);
});

test('only the actions valid for the current state are shown, and Connect never duplicates Start', () => {
  const keys = state => sourceActions(parseSource(source({ state }))).map(a => a.key);
  const always = ['validate', 'preview'];
  const tail = ['edit', 'remove'];
  assert.deepEqual(keys('running'), [...always, 'pause', 'disconnect', ...tail]);
  assert.deepEqual(keys('paused'), [...always, 'resume', 'disconnect', ...tail]);
  assert.deepEqual(keys('connecting'), [...always, 'disconnect', ...tail]);
  assert.deepEqual(keys('inactive'), [...always, 'start', ...tail]);
  assert.deepEqual(keys('failed'), [...always, 'start', ...tail]);
  assert.deepEqual(keys('unknown'), [...always, 'start', ...tail]);
  for (const state of ['inactive', 'connecting', 'running', 'paused', 'failed', 'unknown']) {
    assert.ok(!keys(state).includes('connect'), `${state} must not offer Connect`);
    assert.ok(!keys(state).includes('start') || ['inactive', 'failed', 'unknown'].includes(state), `${state} start only when inactive/failed/unknown`);
  }
});

test('ingest state carries measurable lag or an explicit reason, never an invented number', () => {
  const measured = parseIngestState({ sources: [source()], projection: { measured: true, messages: 167, reason: null, observed_at: '2026-12-07T09:30:00.000Z' } });
  assert.equal(measured.projection.messages, 167);
  assert.equal(measured.projection.observedAt, '2026-12-07T09:30:00.000Z');
  const unavailable = parseIngestState({ sources: [source()], projection: { measured: false, messages: null, reason: 'broker not configured', observed_at: null } });
  assert.equal(unavailable.projection.messages, null);
  assert.match(unavailable.projection.reason, /broker not configured/);
  const missing = parseIngestState({ sources: [source()] });
  assert.equal(missing.projection.messages, null);
});

test('ingest state exposes a stalled publish batch by source', () => {
  const state = parseIngestState({ sources: [source({ id: 'csv1' })], projection: { measured: false, messages: null, reason: 'x', observed_at: null }, sourcesRaw: null, publish: undefined, ...{ sources: [{ id: 'csv1', kind: 'upload.csv', state: 'inactive', publish: { digest: 'c'.repeat(64), stage: 'publishing', started_at: '2026-12-07T05:30:00.000Z', stuck_seconds: 1200, stalled: true, acknowledged: 3, total: 10, reason: 'publish stalled' } }] } });
  assert.equal(state.publish.csv1.stalled, true);
  assert.equal(state.publish.csv1.stuckSeconds, 1200);
  assert.match(state.publish.csv1.reason, /stalled/);
});

test('removal copy never deletes data by default and reads differently when purging', () => {
  const keep = removalCopy(false);
  assert.equal(keep.confirm, 'Remove configuration');
  assert.match(keep.body, /stay in the pipeline/);
  assert.match(keep.body, /off by default/);
  const purge = removalCopy(true);
  assert.notEqual(purge.title, keep.title);
  assert.match(purge.body, /permanently deletes/);
  assert.match(purge.confirm, /delete data/);
});

test('row summary names state, reason, records and last event', () => {
  const text = sourceRowSummary(parseSource(source({ state: 'failed', last_error: 'auth refused', records_ingested: 12, last_event_at: '2026-12-07T00:00:00Z' })));
  assert.match(text, /Failed/);
  assert.match(text, /auth refused/);
  assert.match(text, /12 records ingested/);
  assert.match(text, /last event 2026-12-07T00:00:00Z/);
});

test('errors map to a bounded message with a retry path', () => {
  assert.equal(errorView(0, 'down').kind, 'unavailable');
  assert.equal(errorView(403, 'token denied').kind, 'permission');
  assert.match(errorView(403, 'token denied').message, /Not permitted/);
  assert.equal(errorView(422, 'name is required').kind, 'validation');
  assert.equal(errorView(415, 'wrong type').kind, 'validation');
  assert.equal(errorView(404, 'no route').kind, 'unavailable');
  assert.equal(errorView(500, 'boom').kind, 'other');
  for (const status of [0, 400, 401, 403, 404, 422, 500]) assert.equal(errorView(status, 'x').retry, true);
  assert.ok(errorView(500, 'x'.repeat(1000)).message.length <= 240);
});

test('upload validation rejects type, size and empty files with bounded copy', () => {
  assert.match(validateUpload({ name: 'a.csv', size: 0, type: 'text/csv' }), /empty/);
  assert.match(validateUpload({ name: 'a.txt', size: 50, type: 'text/plain' }), /Only \.csv/);
  assert.match(validateUpload({ name: 'a.csv', size: MAX_UPLOAD_BYTES + 1, type: 'text/csv' }), /limit/);
  assert.equal(validateUpload({ name: 'a.csv', size: 50, type: 'text/csv' }), null);
  const file = new File(['a,b\n1,2'], 'a.csv', { type: 'text/csv' });
  const form = uploadForm(file);
  assert.equal(form.get('file').name, 'a.csv');
});
