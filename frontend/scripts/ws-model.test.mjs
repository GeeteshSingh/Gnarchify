import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  windowSlice, recordsReading, throughputSeries, freshnessSeries, throughputReading, overviewLumen,
  RUNTIME_STATE, runtimeStateFor,
} from '../src/lens/ws-model.ts';

// GET /api/metrics/windows answers newest-first; every consumer must read the newest minutes.
const newestFirst = [
  { minute: '2026-12-30T09:17:00Z', count: 7 },
  { minute: '2026-12-30T09:16:00Z', count: 6 },
  { minute: '2026-12-30T09:15:00Z', count: 5 },
  { minute: '2026-12-30T09:14:00Z', count: 4 },
  { minute: '2026-12-30T09:13:00Z', count: 3 },
];

test('windowSlice takes the newest minutes and returns them oldest-first', () => {
  const slice = windowSlice(newestFirst, 3);
  assert.deepEqual(slice.map(p => p.minute), ['2026-12-30T09:15:00Z', '2026-12-30T09:16:00Z', '2026-12-30T09:17:00Z']);
  assert.deepEqual(slice.map(p => p.count), [5, 6, 7]);
});

test('windowSlice gives the same answer for oldest-first input', () => {
  const ascending = [...newestFirst].reverse();
  assert.deepEqual(windowSlice(ascending, 3).map(p => p.count), [5, 6, 7]);
});

test('Records in window sums the newest minutes, not the oldest', () => {
  const projection = {
    windows: newestFirst, eventCount: 100, quarantineCount: 0, latestIngest: null,
    sourceLabel: 'wikimedia', overall: 'ok',
    projection: { status: 'readable', checkedAt: null, rejectedTotal: null, consecutiveErrors: null, heartbeatAgeSeconds: null },
    broker: { status: 'reachable', checkedAt: null, rejectedTotal: null, consecutiveErrors: null, heartbeatAgeSeconds: null },
    source: { status: 'recent_ack', checkedAt: null, rejectedTotal: null, consecutiveErrors: null, heartbeatAgeSeconds: null },
    consumer: { status: 'progressing', checkedAt: null, rejectedTotal: null, consecutiveErrors: null, heartbeatAgeSeconds: null },
    mode: 'live', attribution: null,
  };
  const reading = recordsReading(projection, 15);
  assert.equal(reading.value, '25');
  assert.match(reading.window, /09:13–09:17 UTC/);
});

test('throughput series and reading follow the same order', () => {
  const series = throughputSeries(newestFirst, 3);
  assert.deepEqual(series.map(p => p.count), [5, 6, 7]);
  const reading = throughputReading(newestFirst, 3, 'wikimedia', 'Runtime data');
  assert.equal(reading.value, '6.0');
  assert.match(reading.window, /09:15–09:17 UTC/);
});

test('freshness series never reports a negative gap on newest-first input', () => {
  const gaps = freshnessSeries(newestFirst, 5).map(p => p.gap);
  assert.equal(gaps.every(g => g === null || g >= 0), true, JSON.stringify(gaps));
  assert.deepEqual(gaps, [0, 0, 0, 0, 0]);
});

test('Lumen does not call unmeasured stages green', () => {
  const stages = [
    { stage: 'collect', label: 'Collect', state: 'grey', detail: 'Not measured', componentId: null },
    { stage: 'store', label: 'Store', state: 'grey', detail: 'Not measured', componentId: null },
    { stage: 'clean', label: 'Clean', state: 'grey', detail: 'Not measured', componentId: null },
    { stage: 'analyse', label: 'Analyse', state: 'grey', detail: 'Not measured', componentId: null },
    { stage: 'deliver', label: 'Deliver', state: 'grey', detail: 'Not measured', componentId: null },
  ];
  const projection = { windows: [], eventCount: 10, quarantineCount: 0, latestIngest: null, sourceLabel: 's', overall: 'ok', mode: 'live', attribution: null };
  const lumen = overviewLumen(projection, stages, null);
  assert.match(lumen.title, /not measured/i);
  assert.match(lumen.cause, /not measured/i);
  assert.doesNotMatch(lumen.cause, /Every stage component .* is green/i);
});

test('Lumen names a failing stage from the snapshot rows', () => {
  const stages = [
    { stage: 'collect', label: 'Collect', state: 'green', detail: '', componentId: 'a' },
    { stage: 'store', label: 'Store', state: 'red', detail: 'broker unreachable', componentId: 'b' },
    { stage: 'clean', label: 'Clean', state: 'green', detail: '', componentId: 'c' },
    { stage: 'analyse', label: 'Analyse', state: 'green', detail: '', componentId: 'd' },
    { stage: 'deliver', label: 'Deliver', state: 'green', detail: '', componentId: 'e' },
  ];
  const projection = { windows: [], eventCount: 10, quarantineCount: 0, latestIngest: null, sourceLabel: 's', overall: 'ok', mode: 'live', attribution: null };
  const lumen = overviewLumen(projection, stages, null);
  assert.match(lumen.title, /failing/i);
  assert.match(lumen.cause, /Store/);
});


test('recorded runs are a static recorded state and never inherit a runtime failure', () => {
  for (const view of ['overview', 'sources', 'explore', 'quarantine', 'alerts']) {
    assert.notEqual(runtimeStateFor({ view, probeAnswered: false, probeRefused: true, hasReading: false }), 'recorded');
  }
  assert.equal(runtimeStateFor({ view: 'runs', probeAnswered: false, probeRefused: true, hasReading: false }), 'recorded');
  assert.equal(runtimeStateFor({ view: 'runs', probeAnswered: true, probeRefused: false, hasReading: true }), 'recorded');
  assert.match(RUNTIME_STATE.recorded.banner, /calls no runtime/i);
});

test('the four runtime conditions are distinct states with their own words and banners', () => {
  const connected = runtimeStateFor({ view: 'overview', probeAnswered: true, probeRefused: false, hasReading: true });
  const notConfigured = runtimeStateFor({ view: 'overview', probeAnswered: false, probeRefused: true, hasReading: false });
  const unreachableNoReading = runtimeStateFor({ view: 'overview', probeAnswered: false, probeRefused: false, hasReading: false });
  const unreachableStale = runtimeStateFor({ view: 'overview', probeAnswered: false, probeRefused: false, hasReading: true });
  assert.deepEqual([connected, notConfigured, unreachableNoReading, unreachableStale], ['connected', 'not-configured', 'unreachable-no-reading', 'unreachable-stale-reading']);
  const words = new Set([connected, notConfigured, unreachableNoReading, unreachableStale].map(state => RUNTIME_STATE[state].word));
  assert.equal(words.size, 4, 'every state reads differently');
  assert.match(RUNTIME_STATE['unreachable-stale-reading'].banner, /last successful read/i);
  assert.match(RUNTIME_STATE['not-configured'].banner, /not configured|static/i);
  assert.match(RUNTIME_STATE['unreachable-no-reading'].banner, /not zero/i);
});


test('the workspace Lumen is structured cause, impact, evidence and next action, with a title-only bubble', () => {
  const stages = [
    { stage: 'collect', label: 'Collect', state: 'green', detail: '', componentId: 'a' },
    { stage: 'store', label: 'Store', state: 'green', detail: '', componentId: 'b' },
    { stage: 'clean', label: 'Clean', state: 'green', detail: '', componentId: 'c' },
    { stage: 'analyse', label: 'Analyse', state: 'green', detail: '', componentId: 'd' },
    { stage: 'deliver', label: 'Deliver', state: 'green', detail: '', componentId: 'e' },
  ];
  const projection = {
    windows: [{ minute: '2026-12-30T09:15:00Z', count: 3 }, { minute: '2026-12-30T09:14:00Z', count: 4 }],
    eventCount: 73859, quarantineCount: 0, latestIngest: null, sourceLabel: 'wikimedia.recentchange', overall: 'ok', mode: 'live', attribution: null,
  };
  const lumen = overviewLumen(projection, stages, null);
  for (const field of [lumen.cause, lumen.impact, lumen.evidence, lumen.next]) assert.ok(field.trim().length > 10);
  assert.match(lumen.evidence, /73,859 events stored/);
  assert.match(lumen.evidence, /minute windows recorded/);
  assert.match(lumen.evidence, /wikimedia\.recentchange/);
  assert.deepEqual(Object.keys(lumen).filter(key => ['cause', 'impact', 'evidence', 'next'].includes(key)).sort(), ['cause', 'evidence', 'impact', 'next']);
  assert.equal('happened' in lumen, false, 'no repeated "what happened" answer');
});
