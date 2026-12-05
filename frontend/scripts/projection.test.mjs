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
test('decodes normal split UTF-8 responses', async () => {
  const original = globalThis.fetch;
  const encoder = new TextEncoder();
  globalThis.fetch = async path => {
    const bytes = encoder.encode(path.endsWith('/health') ? JSON.stringify(health) : JSON.stringify({ windows: [], label: 'é' }));
    return new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(new Uint8Array([byte])); controller.close(); } }));
  };
  try { assert.deepEqual(await loadProjection(new AbortController().signal), { windows: [] }); } finally { globalThis.fetch = original; }
});
for (const chunks of [[200_001], [100_000, 100_001]]) {
  test(`cancels oversized response in ${chunks.length} chunk(s)`, async () => {
    const original = globalThis.fetch;
    let cancelled = false;
    globalThis.fetch = async path => path.endsWith('/health') ? new Response(JSON.stringify(health)) : new Response(new ReadableStream({
      start(controller) { for (const length of chunks) controller.enqueue(new Uint8Array(length)); },
      cancel() { cancelled = true; }
    }));
    try {
      await assert.rejects(loadProjection(new AbortController().signal), /too large/);
      assert.equal(cancelled, true);
    } finally { globalThis.fetch = original; }
  });
}
