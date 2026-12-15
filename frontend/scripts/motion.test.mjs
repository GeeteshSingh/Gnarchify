import test from 'node:test';
import assert from 'node:assert/strict';
import { createSingleFlight, MOTION } from '../src/motion.ts';

test('motion durations stay inside the design brief ranges', () => {
  // Route entrance must be 180–220ms; press 120; move/emphasis 240.
  assert.ok(MOTION.entry >= 180 && MOTION.entry <= 220, `entry ${MOTION.entry} out of 180–220ms`);
  assert.equal(MOTION.press, 120);
  assert.equal(MOTION.move, 240);
  assert.equal(MOTION.spinnerDelay, 150, 'loading affordance defers ~150ms so a fast path shows nothing');
});

test('single-flight guard fires exactly one request for five rapid clicks', async () => {
  const guard = createSingleFlight();
  let calls = 0;
  const task = async () => {
    calls += 1;
    await new Promise(r => setTimeout(r, 40)); // a real in-flight window
    return calls;
  };
  // Five clicks dispatched synchronously before the first one resolves.
  const results = await Promise.all([
    guard.run(task), guard.run(task), guard.run(task), guard.run(task), guard.run(task),
  ]);
  assert.equal(calls, 1, 'only one request actually ran');
  assert.equal(results.filter(r => r.started).length, 1, 'exactly one call started');
  assert.equal(results.filter(r => !r.started).length, 4, 'four clicks were no-ops');
});

test('single-flight guard releases after the task settles (retry works)', async () => {
  const guard = createSingleFlight();
  let calls = 0;
  const task = async () => { calls += 1; return calls; };
  await guard.run(task);
  const second = await guard.run(task);
  assert.equal(guard.busy, false);
  assert.equal(second.started, true, 'a later attempt is allowed');
  assert.equal(calls, 2);
});

test('a failing task still releases the guard', async () => {
  const guard = createSingleFlight();
  await assert.rejects(guard.run(async () => { throw new Error('boom'); }));
  assert.equal(guard.busy, false);
  const ok = await guard.run(async () => 42);
  assert.deepEqual(ok, { started: true, value: 42 });
});
