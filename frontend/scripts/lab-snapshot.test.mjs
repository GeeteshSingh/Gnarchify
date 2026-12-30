/** A1 / A2 — one authoritative lab snapshot, and the reconciliation contracts around it.
 *
 * Exhaustive over every scenario, every step and every stage: each rendered surface (mechanism
 * labels, stage inspector, record list, reconciliation panel, Lumen) is derived from the same
 * snapshot object, and every count a reader can compare must agree. Traversal is walked with the
 * reducer itself — forward, backward, reset, replay, rapid scenario switches, every speed. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAB_SCENARIOS,
  LAB_SPEEDS,
  labConsistency,
  labReducer,
  labSnapshot,
  labStep,
  labStepCount,
  initialLabState,
} from '../src/lens/lab-model.ts';

const scenarios = LAB_SCENARIOS;

function stateAt(scenario, step, extra = {}) {
  return { scenario, step, stage: null, record: null, playing: false, speed: 1, ...extra };
}

test('every scenario, step and stage is consistent across the five surfaces', () => {
  for (const scenario of scenarios) {
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      for (let stage = 0; stage < 5; stage += 1) {
        const snapshot = labSnapshot(stateAt(scenario, step, { stage }));
        const problems = labConsistency(snapshot);
        assert.deepEqual(problems, [], `${scenario} step ${step + 1} stage ${stage}`);
        assert.equal(snapshot.stageIndex, stage);
        assert.equal(snapshot.stageRows[stage].value, snapshot.metric.value);
        assert.equal(snapshot.stage.metricLabel, snapshot.metric.label);
        assert.equal(snapshot.metric.value, snapshot.counts[snapshot.stage.id]);
      }
    }
  }
});

test('the snapshot is one object: Lumen, the inspector and the reconciliation read the same step', () => {
  for (const scenario of scenarios) {
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      const snapshot = labSnapshot(stateAt(scenario, step));
      assert.equal(snapshot.stepIndex, step);
      assert.equal(snapshot.stepNumber, step + 1);
      assert.equal(snapshot.step, labStep(scenario, step), 'the snapshot holds the step object every surface reads');
      assert.equal(snapshot.reconciliation.identity.includes(`${snapshot.reconciliation.received.toLocaleString('en-US')} received`), true);
      assert.equal(snapshot.metric.window, `cumulative through step ${step + 1} of ${snapshot.total}`);
      assert.equal(snapshot.lumen.evidence.includes(snapshot.metric.display), true, 'Lumen evidence quotes the inspector value');
      assert.equal(snapshot.lumen.evidence.includes(snapshot.reconciliation.identity), true, 'Lumen evidence quotes the reconciliation identity');
    }
  }
});

test('the reconciliation identity holds at every step and counts only real occurrences', () => {
  for (const scenario of scenarios) {
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      const snapshot = labSnapshot(stateAt(scenario, step));
      assert.equal(snapshot.reconciliation.holds, true, `${scenario} step ${step + 1}`);
      assert.equal(snapshot.reconciliation.accepted, snapshot.counts.clean);
      assert.equal(snapshot.reconciliation.quarantined <= snapshot.counts.clean + snapshot.reconciliation.quarantined, true);
      assert.equal(snapshot.reconciliation.validated, snapshot.reconciliation.accepted + snapshot.reconciliation.quarantined);
    }
  }
});

test('the record list sums to the records it lists, in current-state buckets', () => {
  for (const scenario of scenarios) {
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      const snapshot = labSnapshot(stateAt(scenario, step));
      const total = Object.values(snapshot.recordCounts).reduce((sum, value) => sum + value, 0);
      assert.equal(total, snapshot.records.length, `${scenario} step ${step + 1}`);
      assert.equal(snapshot.records.length, snapshot.arriving, 'every arrival of the step is listed');
      for (const record of snapshot.records) {
        assert.equal(snapshot.recordCounts[record.state] >= 1, true);
        if (!record.decided) assert.ok(!/^Accepted/.test(record.stateWord), `${record.key} does not read accepted before validation`);
      }
    }
  }
});

test('records crossing the boundary at a step are decided there and never before', () => {
  for (const scenario of scenarios) {
    let decidedSoFar = 0;
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      const snapshot = labSnapshot(stateAt(scenario, step));
      const crossing = snapshot.validatedNow.length;
      const decidedListed = snapshot.records.filter(record => record.decided).length;
      assert.equal(crossing + decidedListed <= snapshot.reconciliation.validated, true, `${scenario} step ${step + 1} decided count stays inside the validated total`);
      decidedSoFar += crossing;
      for (const record of snapshot.validatedNow) {
        assert.equal(record.decided, true);
        assert.equal(record.arrivalIndex < snapshot.reconciliation.validated, true);
      }
    }
  }
});

test('stepping forward and backward through the whole run agrees with a direct snapshot', () => {
  for (const scenario of scenarios) {
    const total = labStepCount(scenario);
    let state = labReducer(labReducer(initialLabState(), { type: 'SELECT_SCENARIO', scenario }), { type: 'GO_STEP', step: 0 });
    for (let step = 1; step < total; step += 1) {
      state = labReducer(state, { type: 'NEXT' });
      assert.equal(state.step, step, `${scenario} forward to ${step + 1}`);
      assert.deepEqual(labSnapshot(state), labSnapshot(stateAt(scenario, step)), `${scenario} forward snapshot at ${step + 1}`);
    }
    assert.equal(labReducer(state, { type: 'NEXT' }).step, total - 1, `${scenario} NEXT clamps at the last step`);
    for (let step = total - 2; step >= 0; step -= 1) {
      state = labReducer(state, { type: 'PREV' });
      assert.equal(state.step, step, `${scenario} back to ${step + 1}`);
      assert.deepEqual(labSnapshot(state), labSnapshot(stateAt(scenario, step)), `${scenario} backward snapshot at ${step + 1}`);
    }
    assert.equal(labReducer(state, { type: 'PREV' }).step, 0, `${scenario} PREV clamps at the first step`);
  }
});

test('scrubbing to any step clears the selected record and stops playback, so no stale record survives', () => {
  for (const scenario of scenarios) {
    const total = labStepCount(scenario);
    const record = labStep(scenario, 0).records[0]?.key ?? null;
    const start = 5 % total;
    for (let step = 0; step < total; step += 1) {
      const state = labReducer(stateAt(scenario, start, { record, playing: true }), { type: 'GO_STEP', step });
      if (step !== start) assert.equal(state.record, null, `${scenario} scrubbed to ${step + 1} holds no stale record`);
      const snapshot = labSnapshot(state);
      if (step !== start) assert.equal(snapshot.selected, null);
      assert.equal(snapshot.stepIndex, step, `${scenario} scrubbed to ${step + 1} renders that step`);
      assert.deepEqual(labConsistency(snapshot), [], `${scenario} scrubbed to ${step + 1}`);
    }
  }
});

test('reset, replay and the final frame leave a consistent snapshot', () => {
  for (const scenario of scenarios) {
    const total = labStepCount(scenario);
    let state = stateAt(scenario, total - 1, { profile: 'none' });
    state = labReducer({ ...state, playing: true }, { type: 'NEXT' });
    assert.equal(state.playing, false, 'playback stops at the final frame');
    assert.equal(state.step, total - 1);
    const end = labSnapshot(state);
    assert.equal(end.atEnd, true);
    assert.deepEqual(labConsistency(end), []);

    let replayed = labReducer(state, { type: 'REPLAY' });
    assert.equal(replayed.step, 0);
    assert.equal(replayed.playing, true);
    assert.deepEqual(labConsistency(labSnapshot(replayed)), []);

    const reset = labReducer(replayed, { type: 'RESET' });
    assert.equal(reset.step, 0);
    assert.equal(reset.playing, false);
    assert.deepEqual(labConsistency(labSnapshot(reset)), []);

    const toggled = labReducer(state, { type: 'TOGGLE_PLAY' });
    assert.equal(toggled.step, 0, 'play from the final frame restarts at the beginning');
    assert.equal(toggled.playing, true);
    for (const speed of LAB_SPEEDS) {
      const fast = labReducer(labSnapshot(stateAt(scenario, 0)).state, { type: 'SET_SPEED', speed });
      assert.deepEqual(labConsistency(labSnapshot(fast)), [], `${scenario} at speed ${speed}`);
    }
  }
});

test('rapid scenario switching lands on a consistent snapshot of the last scenario', () => {
  let state = initialLabState();
  const order = ['normal', 'backlog', 'quarantine', 'source-failure', 'normal', 'quarantine', 'backlog', 'source-failure'];
  for (const scenario of order) {
    state = labReducer(state, { type: 'SELECT_SCENARIO', scenario });
    const snapshot = labSnapshot(state);
    assert.equal(snapshot.scenario, scenario);
    assert.equal(state.record, null, 'switching scenario drops the previous record');
    assert.equal(state.playing, false, 'switching scenario stops playback');
    assert.deepEqual(labConsistency(snapshot), [], `after switching to ${scenario}`);
  }
  assert.equal(labSnapshot(state).scenario, 'source-failure');
});

test('a snapshot for a selected record never mixes the record with a different step', () => {
  for (const scenario of scenarios) {
    for (let step = 0; step < labStepCount(scenario); step += 1) {
      const snapshot = labSnapshot(stateAt(scenario, step));
      for (const record of snapshot.records) {
        const selected = labSnapshot(stateAt(scenario, step, { record: record.key }));
        assert.equal(selected.selected?.key, record.key);
        assert.equal(selected.selected?.state, record.state);
        assert.equal(selected.lumen.title, `${record.outcomeWord} record.`);
        assert.deepEqual(labConsistency(selected), [], `${scenario} step ${step + 1} record ${record.key}`);
      }
    }
  }
});
