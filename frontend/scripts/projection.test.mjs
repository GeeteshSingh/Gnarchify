import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProjection, loadProjection } from '../src/projection.ts';

const health = { status: 'ok', scope: 'projection only' };
test('accepts empty and populated Phase B windows', () => {
  assert.deepEqual(parseProjection(health, { windows: [] }), { windows: [] });
  assert.deepEqual(parseProjection(health, { windows: [{ minute: '2026-12-05T12:00:00Z', count: 7 }] }), { windows: [{ minute: '2026-12-05T12:00:00Z', count: 7 }] });
});
test('rejects invalid health, shape and counts', () => {
  for (const [h, w] of [[{}, { windows: [] }], [health, {}], [health, { windows: [{ minute: 'bad', count: 1 }] }], [health, { windows: [{ minute: '2026-12-05T12:00:00Z', count: -1 }] }], [health, { windows: Array(1441).fill({}) }]]) assert.throws(() => parseProjection(h, w));
});
test('propagates failed requests', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 503 });
  try { await assert.rejects(loadProjection(new AbortController().signal), /503/); } finally { globalThis.fetch = original; }
});
