import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProjection, loadProjection } from '../src/projection.ts';

const health = { status: 'ok', scope: 'projection only', overall_status: 'degraded', components: { projection: { status: 'readable', checked_at: '2026-12-05T12:00:00Z' }, broker: { status: 'unknown', checked_at: null }, source: { status: 'unknown', checked_at: '2026-12-05T12:00:00Z' } } };
const provenance = { mode: 'synthetic', mode_basis: 'operator configured; not verified from records', replay: { status: 'unknown' }, attribution: 'Source: Wikimedia projects, CC BY-SA 4.0' };
test('accepts empty and populated Phase B windows', () => {
  assert.deepEqual(parseProjection(health, { windows: [] }, provenance).windows, []);
  assert.deepEqual(parseProjection(health, { windows: [{ minute: '2026-12-05T12:00:00Z', count: 7 }] }, provenance).windows, [{ minute: '2026-12-05T12:00:00Z', count: 7 }]);
  assert.equal(parseProjection(health, { windows: [] }, provenance).mode, 'synthetic');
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
