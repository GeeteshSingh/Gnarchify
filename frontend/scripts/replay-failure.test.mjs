import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReplay, ReplayError, REPLAY_FAILURES } from '../src/replay.ts';

/** Replace global fetch for one test, restoring it even if the assertion throws. */
async function withFetch(fetchImpl, run) {
  const original = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

const abortError = () => {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
};

test('a watchdog abort is a timeout, never an integrity failure', async () => {
  const controller = new AbortController();
  await withFetch(async () => {
    controller.abort();
    throw abortError();
  }, async () => {
    await assert.rejects(loadReplay(controller.signal), (error) => {
      assert.ok(error instanceof ReplayError);
      assert.equal(error.kind, 'timeout');
      return true;
    });
  });
});

test('an already-aborted signal resolves to the timeout state', async () => {
  const controller = new AbortController();
  controller.abort();
  await withFetch(async () => new Response('{}'), async () => {
    await assert.rejects(loadReplay(controller.signal), (error) => error instanceof ReplayError && error.kind === 'timeout');
  });
});

test('an aborted request never reports the integrity wording', async () => {
  const controller = new AbortController();
  await withFetch(async () => {
    controller.abort();
    throw abortError();
  }, async () => {
    try {
      await loadReplay(controller.signal);
      assert.fail('expected a rejection');
    } catch (error) {
      const copy = REPLAY_FAILURES[error.kind];
      assert.doesNotMatch(`${copy.title} ${copy.message}`, /integrity verification failed/i);
      assert.doesNotMatch(copy.message, /may be altered or from a different run/i);
      assert.match(copy.title, /timed out/i);
    }
  });
});

test('missing artifacts stay missing', async () => {
  await withFetch(async () => new Response('nope', { status: 404 }), async () => {
    await assert.rejects(loadReplay(new AbortController().signal), (error) => error instanceof ReplayError && error.kind === 'missing');
  });
});

test('a server error stays unavailable', async () => {
  await withFetch(async () => new Response('down', { status: 503 }), async () => {
    await assert.rejects(loadReplay(new AbortController().signal), (error) => error instanceof ReplayError && error.kind === 'unavailable');
  });
});

test('invalid served artifacts remain an integrity failure', async () => {
  await withFetch(async () => new Response('{"schema":"wrong"}', { status: 200 }), async () => {
    await assert.rejects(loadReplay(new AbortController().signal), (error) => error instanceof ReplayError && error.kind === 'integrity');
  });
});

test('all four failure states are distinguishable by their text', () => {
  const kinds = /** @type {const} */ (['unavailable', 'missing', 'integrity', 'timeout']);
  const titles = kinds.map(kind => REPLAY_FAILURES[kind].title);
  assert.equal(new Set(titles).size, 4, `titles must be distinct: ${titles.join(' | ')}`);
  const messages = kinds.map(kind => REPLAY_FAILURES[kind].message);
  assert.equal(new Set(messages).size, 4, 'messages must be distinct');
});
