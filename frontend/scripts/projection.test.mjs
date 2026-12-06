import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProjection, loadProjection } from '../src/projection.ts';
import { parseClassification, parseAnomalies, parseUsgs } from '../src/observations.ts';
import { verifyReplay, loadReplay } from '../src/replay.ts';
import { probeTone } from '../src/tones.ts';
import { parseOverrideState, parseReported, computedLabelView, overrideBody, validateOverride, overrideErrorText } from '../src/overrides.ts';
import { createHash } from 'node:crypto';

const health = { status: 'ok', scope: 'projection only', overall_status: 'degraded', components: { projection: { status: 'readable', checked_at: '2026-12-05T12:00:00Z' }, broker: { status: 'unknown', checked_at: null }, source: { status: 'unknown', checked_at: '2026-12-05T12:00:00Z', rejected_total: 3 } } };
const consumer = { status: 'quiet', reason: 'polling, no message yet', checked_at: '2026-12-05T12:00:00Z', consecutive_retriable_errors: 0, heartbeat_age_seconds: 2.5 };
const provenance = { mode: 'synthetic', mode_basis: 'operator configured; not verified from records', replay: { status: 'unknown' }, attribution: 'Source: Wikimedia projects, CC BY-SA 4.0' };
test('accepts empty and populated Phase B windows', () => {
  assert.deepEqual(parseProjection(health, { windows: [] }, provenance).windows, []);
  assert.deepEqual(parseProjection(health, { windows: [{ minute: '2026-12-05T12:00:00Z', count: 7 }] }, provenance).windows, [{ minute: '2026-12-05T12:00:00Z', count: 7 }]);
  const parsed = parseProjection(health, { windows: [] }, provenance);
  assert.equal(parsed.mode, 'synthetic');
  assert.equal(parsed.source.rejectedTotal, 3);
  assert.equal(parsed.consumer.heartbeatAgeSeconds, null, 'absent consumer component is unknown, not healthy');
  assert.equal(parsed.consumer.status, 'unknown');
});
test('rejects invalid health, shape and counts', () => {
  for (const [h, w] of [[{}, { windows: [] }], [health, {}], [health, { windows: [{ minute: 'bad', count: 1 }] }], [health, { windows: [{ minute: '2026-12-05T12:00:00Z', count: -1 }] }], [health, { windows: Array(1441).fill({}) }]]) assert.throws(() => parseProjection(h, w, provenance));
  assert.throws(() => parseProjection(health, { windows: [] }, { ...provenance, replay: { status: 'live' } }));
  assert.throws(() => parseProjection({ ...health, overall_status: 'healthy' }, { windows: [] }, provenance));
});
test('propagates failed requests', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 503 });
  try { await assert.rejects(loadProjection(new AbortController().signal), /503/); } finally { globalThis.fetch = original; }
});
test('decodes normal split UTF-8 responses', async () => {
  const original = globalThis.fetch;
  const encoder = new TextEncoder();
  globalThis.fetch = async path => {
    const bytes = encoder.encode(path.endsWith('/health') ? JSON.stringify(health) : path.endsWith('/provenance') ? JSON.stringify({ ...provenance, attribution: 'é' }) : JSON.stringify({ windows: [] }));
    return new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close(); } }));
  };
  try { assert.equal((await loadProjection(new AbortController().signal)).attribution, 'é'); } finally { globalThis.fetch = original; }
});
for (const chunks of [[200_001], [100_000, 100_001]]) {
  test(`cancels oversized response in ${chunks.length} chunk(s)`, async () => {
    const original = globalThis.fetch;
    let cancelled = false;
    globalThis.fetch = async path => path.endsWith('/health') ? new Response(JSON.stringify(health)) : path.endsWith('/provenance') ? new Response(JSON.stringify(provenance)) : new Response(new ReadableStream({
      start(controller) { for (const length of chunks) controller.enqueue(new Uint8Array(length)); },
      cancel() { cancelled = true; }
    }));
    try {
      await assert.rejects(loadProjection(new AbortController().signal), /too large/);
      assert.equal(cancelled, true);
    } finally { globalThis.fetch = original; }
  });
}
test('maps probe words to tones and keeps unrecognised words unknown', () => {
  for (const status of ['ok', 'healthy', 'readable', 'reachable', 'recent_ack', 'progressing', 'quiet']) assert.equal(probeTone(status), 'healthy', status);
  assert.equal(probeTone('OK'), 'healthy');
  for (const status of ['degraded', 'retrying', 'rejected', 'unavailable', 'stale', 'failed']) assert.equal(probeTone(status), 'degraded', status);
  for (const status of ['unknown', '', 'not_reported', 'okay-ish']) assert.equal(probeTone(status), 'unknown', status);
});
test('reads consumer counters and keeps missing counters unknown', () => {
  const withConsumer = { ...health, components: { ...health.components, consumer } };
  const parsed = parseProjection(withConsumer, { windows: [] }, provenance);
  assert.equal(parsed.consumer.status, 'quiet');
  assert.equal(parsed.consumer.heartbeatAgeSeconds, 2.5);
  assert.equal(parsed.consumer.consecutiveErrors, 0);
  const degraded = { ...withConsumer, components: { ...withConsumer.components, consumer: { ...consumer, status: 'degraded', consecutive_retriable_errors: 7 } } };
  assert.equal(parseProjection(degraded, { windows: [] }, provenance).consumer.consecutiveErrors, 7);
  const bogus = { ...withConsumer, components: { ...withConsumer.components, consumer: { ...consumer, status: 'healthy-ish' } } };
  assert.throws(() => parseProjection(bogus, { windows: [] }, provenance));
  const noCounters = { ...withConsumer, components: { ...withConsumer.components, consumer: { status: 'unknown', reason: 'no consumer counters recorded', checked_at: '2026-12-05T12:00:00Z' } } };
  assert.equal(parseProjection(noCounters, { windows: [] }, provenance).consumer.status, 'unknown');
});
test('rejects malformed UTF-8', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async path => path.endsWith('/health') ? new Response(JSON.stringify(health)) : path.endsWith('/provenance') ? new Response(JSON.stringify(provenance)) : new Response(new Uint8Array([0xc3, 0x28]));
  try { await assert.rejects(loadProjection(new AbortController().signal), TypeError); } finally { globalThis.fetch = original; }
});
test('propagates abort without accepting a partial response', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_path, { signal }) => {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  };
  try {
    const controller = new AbortController();
    const result = loadProjection(controller.signal);
    controller.abort();
    await assert.rejects(result, { name: 'AbortError' });
  } finally { globalThis.fetch = original; }
});
test('validates instantaneous classification and source identity', () => {
  const row = { source: 'wikimedia.recentchange', classification_kind: 'instantaneous_sample', stability: 'not_established', confidence_basis: 'uncalibrated heuristic; not a probability', observation_basis: 'deduplicated Silver ingest timestamps', label: 'UNKNOWN', reason: 'idle', raw_confidence: 0.5, sample_limit: 1000, sample_size: 4, evaluated_at: '2026-12-05T12:00:00Z' };
  assert.equal(parseClassification(row, row.source).label, 'UNKNOWN');
  assert.throws(() => parseClassification(row, 'upload.csv'));
  assert.throws(() => parseClassification({ ...row, raw_confidence: 5 }, row.source));
});
test('validates scored and unscored anomalies and bounded rows', () => {
  const base = { source: 'upload.csv', method: 'rolling_mad_observed_windows', calibration: 'uncalibrated heuristic, not a probability', threshold: 3.5, baseline_min: 5, baseline_limit: 20 };
  const unscored = { minute: '2026-12-05T12:00:00Z', count: 7, status: 'zero_mad', score: null, is_anomaly: null };
  assert.equal(parseAnomalies({ ...base, windows: [unscored] }, 'upload.csv').windows[0].isAnomaly, null);
  assert.equal(parseAnomalies({ ...base, windows: [unscored] }, 'upload.csv').threshold, 3.5);
  assert.throws(() => parseAnomalies({ ...base, threshold: -1, windows: [] }, 'upload.csv'));
  assert.throws(() => parseAnomalies({ ...base, windows: [{ ...unscored, is_anomaly: false }] }, 'upload.csv'));
  assert.throws(() => parseAnomalies({ ...base, windows: Array(1441).fill(unscored) }, 'upload.csv'));
});
test('preserves unknown USGS state and uncertain loss counters', () => {
  assert.equal(parseUsgs({ status: 'unknown', checked_at: '2026-12-05T12:00:00Z' }).status, 'unknown');
  const state = { status: 'observed', checked_at: '2026-12-05T12:00:00Z', counters_since: '2026-12-05T11:00:00Z', historical_loss: 'unknown', attempts: 3, completed: 2, unknown_loss_batches: 1, potential_unacknowledged_observations: 4, inflight_unresolved: false };
  assert.equal(parseUsgs(state).uncertain, 1);
  const active = parseUsgs({ ...state, inflight_unresolved: true, unknown_loss_batches: 0, potential_unacknowledged_observations: 0 });
  assert.equal(active.inFlight, true);
  assert.equal(active.uncertain, 0);
  assert.equal(active.potential, 0);
  assert.equal(active.countersSince, '2026-12-05T11:00:00Z');
  assert.equal(parseUsgs({ ...state, counters_since: null }).countersSince, null);
  assert.throws(() => parseUsgs({ ...state, counters_since: 'invalid' }));
  assert.throws(() => parseUsgs({ ...state, inflight_unresolved: undefined }));
  assert.throws(() => parseUsgs({ ...state, historical_loss: 'none' }));
});
test('checks replay byte hashes, metadata and tampering', async () => {
  const enc = v => new TextEncoder().encode(JSON.stringify(v));
  const hash = b => createHash('sha256').update(b).digest('hex');
  const recorded = '2026-12-05T12:00:00.000Z';
  const windows = [{ minute: '2026-12-05T12:00:00Z', count: 1 }];
  const anomalies = [{ minute: windows[0].minute, count: 1, status: 'insufficient_baseline', score: null, is_anomaly: null }];
  const analysis = { method: 'rolling_mad_observed_windows', calibration: 'uncalibrated heuristic; not a probability', threshold: 3.5, baseline_min: 5, baseline_limit: 20 };
  const run = enc({ schema: 'livelens.pipeline-run/1', mode: 'PIPELINE_REPLAY', recorded_at: recorded, windows, anomalies, analysis });
  const demo = enc({ schema: 'livelens.demo-replay/1', mode: 'DEMO_REPLAY', source: 'usgs.earthquake.summary', source_status: 'historical_not_live', freshness_basis: 'recording time; not current live freshness', recorded_at: recorded, attribution: 'USGS', pipeline_run_sha256: hash(run), windows, anomalies, analysis });
  const manifest = enc({ schema: 'livelens.demo-manifest/1', mode: 'DEMO_REPLAY', integrity: 'hashes do not authenticate source origin', recorded_at: recorded, demo_sha256: hash(demo), pipeline_run_sha256: hash(run) });
  assert.equal((await verifyReplay(manifest, demo, run)).recordedAt, recorded);
  const tampered = Uint8Array.from(demo); tampered[tampered.length - 1] = 32;
  await assert.rejects(verifyReplay(manifest, tampered, run));
  const wrongHash = enc({ schema: 'livelens.demo-manifest/1', mode: 'DEMO_REPLAY', integrity: 'hashes do not authenticate source origin', recorded_at: recorded, demo_sha256: '0'.repeat(64), pipeline_run_sha256: hash(run) });
  await assert.rejects(verifyReplay(wrongHash, demo, run), /integrity/);
});
test('caps replay artifact bytes while streaming', async () => {
  const original = globalThis.fetch;
  let cancelled = false;
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(1024 * 1024 + 1)); }, cancel() { cancelled = true; } }));
  try { await assert.rejects(loadReplay(new AbortController().signal), /too large/); assert(cancelled); } finally { globalThis.fetch = original; }
});

// ---- classification override with its audit trail (AC-V1-11) ----
const entry = { id: 1, source: 'usgs.earthquake.summary', actor: 'ops', reason: 'known fault', from_label: 'UNKNOWN', to_label: 'BATCH', recorded_at: '2026-12-06T06:00:00.000Z', prev_sha256: '0'.repeat(64), entry_sha256: 'a'.repeat(64) };
const overrideDoc = { source: 'usgs.earthquake.summary', current: { label: 'BATCH', actor: 'ops', reason: 'known fault', recorded_at: '2026-12-06T06:00:00.000Z', from_label: 'UNKNOWN', entry_sha256: 'a'.repeat(64) }, cleared_at: null, history: [entry], history_entries: 1, capacity_per_source: 200, append_only: true, chain_valid: true, scope: 'reported label only' };

test('reads the override state, its history and its verdicts', () => {
  const parsed = parseOverrideState(overrideDoc, 'usgs.earthquake.summary');
  assert.equal(parsed.current.label, 'BATCH');
  assert.equal(parsed.current.recordedAt, '2026-12-06T06:00:00.000Z');
  assert.equal(parsed.history.length, 1);
  assert.equal(parsed.history[0].toLabel, 'BATCH');
  assert.equal(parsed.chainValid, true);
  assert.equal(parsed.capacityPerSource, 200);
});

test('refuses an override document that cannot be trusted', () => {
  assert.throws(() => parseOverrideState({ ...overrideDoc, append_only: false }, 'usgs.earthquake.summary'), /not append-only/);
  assert.throws(() => parseOverrideState({ ...overrideDoc, chain_valid: 'yes' }, 'usgs.earthquake.summary'), /chain verdict/);
  assert.throws(() => parseOverrideState(overrideDoc, 'upload.csv'), /another source/);
  assert.throws(() => parseOverrideState({ ...overrideDoc, current: { ...overrideDoc.current, entry_sha256: 'b'.repeat(64) } }, 'usgs.earthquake.summary'), /not the newest/);
  assert.throws(() => parseOverrideState({ ...overrideDoc, history: [{ ...entry, entry_sha256: 'zz' }] }, 'usgs.earthquake.summary'), /digest/);
});

test('keeps the computed label visible when an override is in force', () => {
  const doc = { source: 'usgs.earthquake.summary', label: 'BATCH', computed_label: 'UNKNOWN', override_applied: true, override: overrideDoc.current };
  const reported = parseReported(doc, 'usgs.earthquake.summary');
  assert.equal(reported.label, 'BATCH');
  assert.equal(reported.computedLabel, 'UNKNOWN');
  assert.equal(reported.override.actor, 'ops');
  assert.throws(() => parseReported({ ...doc, computed_label: 'BATCH' }, 'usgs.earthquake.summary'), /must differ/);
  const plain = parseReported({ source: 'upload.csv', label: 'UNKNOWN', computed_label: 'UNKNOWN', override_applied: false }, 'upload.csv');
  assert.equal(plain.override, null);
});

test('the panel caption is the API computed label, never the override or a guess', () => {
  const doc = { source: 'usgs.earthquake.summary', label: 'BATCH', computed_label: 'STREAMING', override_applied: true, override: overrideDoc.current };
  const reported = parseReported(doc, 'usgs.earthquake.summary');
  const view = computedLabelView({ status: 'ready', data: reported });
  assert.equal(view.value, 'STREAMING');
  assert.equal(view.value, reported.computedLabel);
  assert.notEqual(view.value, reported.label);
  assert.match(view.caption, /computed label/);
  const failed = computedLabelView({ status: 'error', error: new Error('boom') });
  assert.equal(failed.value, null);
  assert.match(failed.caption, /not reported/);
  assert.doesNotMatch(failed.caption, /UNKNOWN/);
  const pending = computedLabelView({ status: 'loading' });
  assert.equal(pending.value, null);
  assert.match(pending.caption, /not reported/);
});

test('builds the documented POST body and never sends a timestamp', () => {
  const body = overrideBody({ source: 'usgs.earthquake.summary', actor: '  ops  ', reason: ' known fault ', fromLabel: 'UNKNOWN', toLabel: 'BATCH' });
  assert.deepEqual(Object.keys(body).sort(), ['actor', 'from_label', 'reason', 'source', 'to_label']);
  assert.deepEqual(body, { source: 'usgs.earthquake.summary', actor: 'ops', reason: 'known fault', from_label: 'UNKNOWN', to_label: 'BATCH' });
  assert.equal('recorded_at' in body, false);
});

test('requires an author and a reason before anything is written', () => {
  const base = { source: 'upload.csv', actor: 'ops', reason: 'why', fromLabel: null, toLabel: 'BATCH' };
  assert.equal(validateOverride(base), null);
  assert.match(validateOverride({ ...base, actor: '   ' }), /author is required/);
  assert.match(validateOverride({ ...base, reason: '' }), /reason is required/);
  assert.match(validateOverride({ ...base, actor: 'x'.repeat(65) }), /64 characters/);
  assert.match(validateOverride({ ...base, reason: 'x'.repeat(501) }), /500 characters/);
});

test('maps each refusal to a message that says nothing was written', () => {
  assert.match(overrideErrorText(503, 'override history integrity check failed'), /integrity check/);
  assert.match(overrideErrorText(503, 'override history integrity check failed'), /Nothing was written/);
  assert.match(overrideErrorText(409, 'override log is full for this source'), /200-entry log/);
  assert.match(overrideErrorText(422, 'actor must not be blank'), /Nothing was written/);
  assert.match(overrideErrorText(503, 'override store not configured'), /not writable/);
  assert.match(overrideErrorText(500, 'boom'), /HTTP 500/);
});
