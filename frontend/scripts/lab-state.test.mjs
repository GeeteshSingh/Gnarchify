import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LAB_SCENARIOS,
  explainRecord,
  initialLabState,
  labFocusStage,
  labMetric,
  labPebble,
  labReconciliation,
  labReducer,
  labStageRows,
  labStep,
  labLumenAnswers,
  labStartStep,
  labStepCount,
  labSteps,
  labValidatedNow,
  labValidatedNowRecords,
  labRejectedSoFarRecords,
} from '../src/lens/lab-model.ts';

const scenarios = LAB_SCENARIOS;

test('every scenario builds the same steps twice (deterministic engine)', () => {
  for (const scenario of scenarios) {
    const first = labSteps(scenario);
    const second = labSteps(scenario);
    assert.deepEqual(first, second, scenario);
    assert.ok(first.length >= 4, scenario);
  }
});

test('the reconciliation identity holds at every step of every scenario', () => {
  for (const scenario of scenarios) {
    for (let i = 0; i < labStepCount(scenario); i += 1) {
      const step = labStep(scenario, i);
      const recon = labReconciliation(step);
      assert.equal(recon.holds, true, `${scenario} step ${i + 1}`);
      assert.equal(recon.received, recon.accepted + recon.quarantined + recon.pending, `${scenario} step ${i + 1}`);
      assert.equal(recon.identity, `${recon.received.toLocaleString('en-US')} received = ${recon.accepted.toLocaleString('en-US')} accepted + ${recon.quarantined.toLocaleString('en-US')} quarantined + ${recon.pending.toLocaleString('en-US')} pending`);
      assert.equal(recon.pendingNote === null, recon.pending === 0, `${scenario} step ${i + 1} pending note only when pending > 0`);
      assert.equal(recon.unit, 'records (count)');
      assert.match(recon.window, new RegExp(`step ${i + 1} of ${step.total}`));
    }
  }
});

test('every stage metric carries label, value, unit, window, source and scope', () => {
  for (const scenario of scenarios) {
    for (let i = 0; i < labStepCount(scenario); i += 1) {
      const step = labStep(scenario, i);
      step.stages.forEach((stage, index) => {
        const metric = labMetric(step, index);
        assert.equal(metric.stageId, stage.id);
        assert.equal(metric.label, stage.metricLabel);
        assert.equal(metric.value, step.counts[stage.id]);
        assert.equal(metric.value, metric.value);
        assert.equal(metric.unit, 'records (count)');
        assert.match(metric.window, new RegExp(`step ${i + 1} of ${step.total}`));
        assert.match(metric.source, /deterministic playground engine/);
        assert.match(metric.source, /·/);
        assert.match(metric.scope, /^simulated scenario · /);
        assert.ok(metric.evidencePath.length > 0, 'evidence path present');
        for (const field of [metric.label, metric.display, metric.unit, metric.window, metric.source, metric.scope, metric.purpose, metric.dependency]) {
          assert.ok(typeof field === 'string' && field.trim().length > 0, `${stage.id} field empty`);
        }
      });
      const rows = labStageRows(step);
      assert.equal(rows.length, 5);
      assert.deepEqual(rows.map(row => row.value), step.stages.map(stage => step.counts[stage.id]));
    }
  }
});

test('the stage metric never presents a simulated value as live', () => {
  for (const scenario of scenarios) {
    const metric = labMetric(labStep(scenario, 0), 0);
    assert.match(metric.scope, /simulated/);
    assert.doesNotMatch(metric.display, /live/);
  }
});

test('the lab opens on the scenario that defines the first screen', () => {
  const state = initialLabState();
  assert.equal(state.scenario, 'backlog');
  assert.equal(state.step, labStep(state.scenario, state.step).index);
  assert.equal(state.stage, null);
  assert.equal(state.playing, false);
});

test('scenario changes reset the record and land on that scenario\'s defining step', () => {
  let state = initialLabState();
  state = labReducer(state, { type: 'SELECT_RECORD', key: '2-synthetic-0' });
  state = labReducer(state, { type: 'SELECT_SCENARIO', scenario: 'quarantine' });
  assert.equal(state.scenario, 'quarantine');
  assert.equal(state.record, null);
  assert.equal(state.playing, false);
  assert.equal(state.step, labStartStep('quarantine'));
  assert.equal(state.stage, null, 'the scenario switch re-focuses the stage');
  assert.equal(labReducer(state, { type: 'SELECT_SCENARIO', scenario: 'quarantine' }), state, 'same scenario is a no-op');
});

test('stepping clamps at both ends and clears the selected record', () => {
  let state = { ...initialLabState(), scenario: 'normal', step: 0, record: null };
  state = labReducer(state, { type: 'PREV' });
  assert.equal(state.step, 0);
  state = labReducer(state, { type: 'SELECT_RECORD', key: labStep('normal', 0).records[0].key });
  state = labReducer(state, { type: 'NEXT' });
  assert.equal(state.step, 1);
  assert.equal(state.record, null);
  const total = labStepCount('normal');
  state = labReducer(state, { type: 'GO_STEP', step: 999 });
  assert.equal(state.step, total - 1);
  state = labReducer(state, { type: 'NEXT' });
  assert.equal(state.step, total - 1);
  assert.equal(state.playing, false);
  state = labReducer(state, { type: 'GO_STEP', step: -5 });
  assert.equal(state.step, 0);
});

test('reset returns to the first step and stops playback', () => {
  let state = { ...initialLabState(), step: 3, playing: true };
  state = labReducer(state, { type: 'RESET' });
  assert.equal(state.step, 0);
  assert.equal(state.playing, false);
});

test('play from the last step restarts at the first; pause keeps the step', () => {
  const total = labStepCount('backlog');
  let state = { ...initialLabState(), step: total - 1 };
  state = labReducer(state, { type: 'TOGGLE_PLAY' });
  assert.equal(state.playing, true);
  assert.equal(state.step, 0);
  state = labReducer(state, { type: 'NEXT' });
  state = labReducer(state, { type: 'TOGGLE_PLAY' });
  assert.equal(state.playing, false);
  assert.equal(state.step, 1);
  state = labReducer(state, { type: 'STOP_PLAY' });
  assert.equal(state.playing, false);
});

test('selecting a record toggles it and pauses playback', () => {
  const key = labStep('normal', 0).records[0].key;
  let state = { ...initialLabState(), scenario: 'normal', step: 0, playing: true };
  state = labReducer(state, { type: 'SELECT_RECORD', key });
  assert.equal(state.record, key);
  assert.equal(state.playing, false);
  state = labReducer(state, { type: 'SELECT_RECORD', key });
  assert.equal(state.record, null);
});

test('every record in every step has an honest explanation of its current state', () => {
  for (const scenario of scenarios) {
    for (let i = 0; i < labStepCount(scenario); i += 1) {
      const step = labStep(scenario, i);
      for (const record of step.records) {
        const explanation = explainRecord(step, record);
        assert.equal(explanation.path.length, 5, record.key);
        assert.equal(explanation.outcome, record.outcome, 'the eventual fixture outcome is kept as the fixture outcome');
        const byStage = Object.fromEntries(explanation.path.map(item => [item.stageId, item.verdict]));
        assert.equal(byStage.collect, 'passed');
        if (explanation.state === 'arrived') {
          assert.equal(explanation.decided, false, `${record.key} is not decided yet`);
          assert.equal(byStage.store, 'pending');
          assert.equal(byStage.clean, 'pending');
          assert.equal(byStage.analyse, 'pending');
          assert.equal(byStage.deliver, 'pending');
          assert.match(explanation.sentence, /not reached the validation boundary/);
          assert.match(explanation.stateWord, /Arrived at Collect/);
        } else if (explanation.state === 'pending') {
          assert.equal(explanation.decided, false, `${record.key} is not decided yet`);
          assert.equal(byStage.store, 'passed');
          assert.equal(byStage.clean, 'pending');
          assert.equal(byStage.analyse, 'pending');
          assert.match(explanation.sentence, /neither accepted nor quarantined/);
          assert.match(explanation.stateWord, /Stored raw · waiting at Clean/);
        } else if (explanation.state === 'accepted') {
          assert.equal(explanation.decided, true);
          assert.equal(record.outcome, 'accepted');
          assert.equal(byStage.store, 'passed');
          assert.equal(byStage.clean, 'passed');
          assert.equal(byStage.analyse, 'untracked');
          assert.equal(byStage.deliver, 'untracked');
          assert.match(explanation.path[3].detail, /does not track individual records/i);
        } else {
          assert.equal(explanation.decided, true);
          assert.ok(explanation.reason, `${record.key} carries the engine's reason`);
          assert.equal(byStage.store, 'passed');
          assert.equal(byStage.clean, 'stopped');
          assert.equal(byStage.analyse, 'stopped');
          assert.equal(byStage.deliver, 'stopped');
          assert.match(explanation.sentence, /not dropped|stay inspectable|kept in quarantine|duplicate/i);
        }
        assert.deepEqual(explainRecord(step, record), explanation, 'explanation is deterministic');
      }
    }
  }
});

test('a record crossing the validation boundary is explained at the step where it is decided', () => {
  const crossing = labSteps('quarantine').map(step => ({ step, decided: labValidatedNow(step) })).find(item => item.decided.length > 0);
  assert.ok(crossing, 'the quarantine scenario decides records at a step');
  assert.ok(crossing.decided.every(item => item.decided), 'every record crossing the boundary has a decided state');
  assert.ok(crossing.decided.some(item => item.state === 'quarantined'), 'the rejected rows are shown as quarantined once validation reached them');
  for (const item of crossing.decided) {
    assert.notEqual(item.state, 'arrived', 'a validated record is no longer only arrived');
    assert.ok(item.arrivalIndex < crossing.step.reconciliation.validated);
  }
  assert.deepEqual(labValidatedNowRecords(crossing.step).map(r => r.key), crossing.decided.map(r => r.key));
});

test('a quarantined record names its engine reason and never claims to reach Analyse', () => {
  const decided = labSteps('quarantine').flatMap(step => labValidatedNow(step)).find(item => item.state === 'quarantined');
  assert.ok(decided, 'the quarantine scenario lists a rejected row once validation reaches it');
  assert.ok(decided.reason, 'the rejected row carries a reason code');
  assert.match(decided.sentence, new RegExp(decided.reason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const analyse = decided.path.find(item => item.stageId === 'analyse');
  assert.equal(analyse.verdict, 'stopped');
  assert.match(analyse.detail, /do not enter the aggregation/i);
});

test('a record that has not reached validation never reads accepted, even when its fixture will be', () => {
  const first = labStep('normal', 0);
  const arrived = first.records[0];
  const explanation = explainRecord(first, arrived);
  assert.equal(explanation.state, 'arrived');
  assert.equal(explanation.outcome, 'accepted', 'the fixture outcome is accepted');
  assert.notEqual(explanation.outcomeWord, 'Accepted', 'but the record does not read accepted yet');
  assert.equal(explanation.decided, false);
  assert.ok(!explanation.path.some(item => item.verdict === 'passed' && item.stageId !== 'collect'));
});

test('pebble follows the engine signals: playing, failure, warning, recovery, explaining', () => {
  const failed = labStep('source-failure', 3);
  const failedIndex = failed.stages.findIndex(stage => stage.state === 'failed');
  assert.ok(failedIndex >= 0);
  assert.equal(labPebble({ scenario: 'source-failure', step: 3, stage: null, record: null, playing: false }, failed, labFocusStage(failed, null)), 'failure');
  assert.equal(labPebble({ scenario: 'source-failure', step: 3, stage: null, record: null, playing: true }, failed, failedIndex), 'processing');
  const backlog = labStep('backlog', 2);
  const degraded = backlog.stages.findIndex(stage => stage.state === 'degraded');
  assert.equal(labPebble({ scenario: 'backlog', step: 2, stage: null, record: null, playing: false }, backlog, degraded), 'warning');
  const last = labStepCount('source-failure') - 1;
  const recovered = labStep('source-failure', last);
  assert.equal(labPebble({ scenario: 'source-failure', step: last, stage: null, record: null, playing: false }, recovered, labFocusStage(recovered, null)), 'recovery');
});

test('the focus stage is the first that is not working, else the first working stage', () => {
  const failed = labStep('source-failure', 3);
  assert.equal(labFocusStage(failed, null), 0);
  const backlog = labStep('backlog', 2);
  assert.equal(labFocusStage(backlog, null), 1);
  assert.equal(labFocusStage(backlog, 4), 4, 'an explicit selection wins');
});

test('the quarantine scenario really quarantines and the source-failure scenario really fails', () => {
  const quarantineSteps = labSteps('quarantine');
  const lastQuarantine = quarantineSteps[quarantineSteps.length - 1];
  assert.ok(quarantineSteps.some(step => step.reconciliation.quarantined > 0), 'the scenario quarantines rows');
  assert.equal(labReconciliation(lastQuarantine).holds, true);
  const failureSteps = labSteps('source-failure');
  assert.ok(failureSteps.some(step => step.stages.some(stage => stage.state === 'failed')));
  assert.ok(failureSteps[failureSteps.length - 1].stages.every(stage => stage.state !== 'failed'), 'the last step recovers');
});

test('playback speed is part of the state and survives a scenario change', () => {
  let state = initialLabState();
  assert.equal(state.speed, 1);
  state = labReducer(state, { type: 'SET_SPEED', speed: 2 });
  assert.equal(state.speed, 2);
  state = labReducer(state, { type: 'SELECT_SCENARIO', scenario: 'normal' });
  assert.equal(state.speed, 2);
  state = labReducer(state, { type: 'SET_SPEED', speed: 0.5 });
  assert.equal(state.speed, 0.5);
  assert.equal(labReducer(state, { type: 'SET_SPEED', speed: 0.5 }), state, 'same speed is a no-op');
});

test('scrubbing jumps to any step without ending playback', () => {
  let state = { ...initialLabState(), scenario: 'normal', step: 0, playing: true, record: null };
  state = labReducer(state, { type: 'GO_STEP', step: 4 });
  assert.equal(state.step, 4);
  assert.equal(state.playing, true);
  assert.equal(state.record, null);
});

test('Lumen answers cause, impact, evidence and next action from the engine for every stage of every step', () => {
  for (const scenario of scenarios) {
    for (let i = 0; i < labStepCount(scenario); i += 1) {
      const step = labStep(scenario, i);
      const state = { scenario, step: i, stage: null, record: null, playing: false, speed: 1 };
      step.stages.forEach((stage, index) => {
        const answers = labLumenAnswers(state, step, index);
        for (const field of [answers.cause, answers.impact, answers.evidence, answers.next, answers.title]) {
          assert.ok(typeof field === 'string' && field.trim().length > 10, `${scenario} ${i + 1} ${stage.id}`);
        }
        assert.ok(answers.cause.includes(stage.name), 'names the stage');
        assert.ok(answers.cause.includes(`step ${i + 1} of ${step.total}`), 'names the step window');
        assert.ok(answers.cause.endsWith(step.notes.why), 'cause carries the engine note verbatim');
        assert.equal(answers.next, step.notes.recovery, 'next action is the engine note verbatim');
        assert.ok(answers.impact.includes(step.notes.affected), 'impact names the engine stage');
        assert.ok(answers.evidence.includes(stage.metricLabel), 'evidence names the measured metric');
        assert.ok(answers.evidence.includes(stage.evidencePath), 'evidence names the file on disk');
        assert.ok(answers.evidence.includes(step.scenario === scenario ? 'Reconciliation:' : ''), 'evidence carries the reconciliation identity');
        assert.ok(Array.isArray(answers.nav) && answers.nav.length >= 1, 'offers at least one related target');
        const pool = [...step.records, ...labValidatedNowRecords(step), ...labRejectedSoFarRecords(step)];
        assert.ok(answers.nav.every(item => item.id !== 'record' || pool.some(record => record.outcome !== 'accepted')), 'record link only when a rejected record is in this snapshot');
        assert.ok(answers.nav.every(item => item.id !== 'recovery' || (scenario === 'source-failure' && i < step.total - 1)), 'recovery link only on a failed source-failure step');
      });
    }
  }
});

test('Lumen offers the record, reconciliation and recovery targets where they exist', () => {
  const step = labStep('source-failure', 3);
  const answers = labLumenAnswers({ scenario: 'source-failure', step: 3, stage: null, record: null, playing: false, speed: 1 }, step, 0);
  assert.deepEqual(answers.nav.map(item => item.id).sort(), ['reconciliation', 'recovery']);
  assert.equal(answers.state, 'failure');
  const qStep = labStep('quarantine', 1);
  const qAnswers = labLumenAnswers({ scenario: 'quarantine', step: 1, stage: 2, record: null, playing: false, speed: 1 }, qStep, 2);
  assert.deepEqual(qAnswers.nav.map(item => item.id).sort(), ['record', 'reconciliation'].sort());
});

test('Lumen explains a selected record by its current state, not its fixture outcome', () => {
  const step = labStep('normal', 0);
  const record = step.records[0];
  const answers = labLumenAnswers({ scenario: 'normal', step: 0, stage: null, record: record.key, playing: false, speed: 1 }, step, 2);
  assert.equal(answers.title, 'Arrived record.');
  assert.match(answers.cause, /not reached the validation boundary/i);
  assert.match(answers.impact, /not yet reached validation/i);
  assert.match(answers.next, /neither accepted nor quarantined/i);
});
