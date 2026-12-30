import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PEBBLE_STATES, PEBBLE_LOOKS, pebbleLook, pebbleAccent, uniformFor } from '../src/lens/pebble-state.ts';
import {
  LANDING_SCENARIOS, SCENARIO_CHIP, SCENARIO_PEAK_STEP,
  initialLandingState, landingReducer, landingStep, stageUniforms, focusStage,
  pebbleStateFor, lumenReading, landingChips, scenarioMeta, stepOf,
} from '../src/lens/landing-model.ts';
import { projectPoint, labelPositions, cameraFor, MECH_X } from '../src/flume/projection.ts';
import { onboardingPebble, initialOnboardingState } from '../src/lens/onboarding-model.ts';

test('Pebble has exactly eight signal states, each a distinct deterministic pose', () => {
  assert.equal(PEBBLE_STATES.length, 8);
  const sigs = PEBBLE_STATES.map(name => {
    const l = pebbleLook(name);
    return [l.state, l.eye, l.aspect, l.look, l.lean, l.lift, l.tone].join('|');
  });
  assert.equal(new Set(sigs).size, 8, 'no two states share eye, gaze, posture and tone');
  for (const name of PEBBLE_STATES) {
    assert.deepEqual(pebbleLook(name), PEBBLE_LOOKS[name], `${name} is deterministic`);
  }
});

test('Pebble state is carried by shape and posture, not colour alone', () => {
  // validating vs waiting differ in eye aspect (slit vs half-lidded) and brightness, both aqua.
  const validating = pebbleLook('validating');
  const waiting = pebbleLook('waiting');
  assert.equal(validating.tone, waiting.tone);
  assert.notEqual(validating.aspect, waiting.aspect);
  assert.notEqual(validating.glow, waiting.glow);
  // warning vs failure differ in tone and shape.
  assert.notEqual(pebbleLook('warning').aspect, pebbleLook('failure').aspect);
  assert.notEqual(pebbleLook('warning').tone, pebbleLook('failure').tone);
  // failure droops forward, recovery lifts.
  assert.ok(pebbleLook('failure').lean > 0);
  assert.ok(pebbleLook('recovery').lift > 0);
  // 40 px legibility: every state keeps an eye at least ~4 CSS px wide in the 40 px tile
  // (pebble2d boosts eyes by 2.0 in small mode, mapping look.eye * 100 into a 200 px body space).
  for (const name of PEBBLE_STATES) {
    const l = pebbleLook(name);
    const widthPx = l.eye * 100 * 2 * (40 / 200) * 2.0;
    assert.ok(widthPx >= 3.9, `${name} eye width at 40px was ${widthPx.toFixed(2)}`);
  }
});

test('accent tones are theme-specific RGB triples', () => {
  for (const tone of ['aqua', 'amber', 'red']) {
    const dark = pebbleAccent(tone, true);
    const light = pebbleAccent(tone, false);
    assert.equal(dark.length, 3);
    assert.notDeepEqual(dark, light);
    for (const v of [...dark, ...light]) assert.ok(v >= 0 && v <= 1);
  }
});

test('engine stage states map onto the four shader states', () => {
  assert.equal(uniformFor('working'), 0);
  assert.equal(uniformFor('degraded'), 1);
  assert.equal(uniformFor('failed'), 2);
  assert.equal(uniformFor('inactive'), 3);
  assert.equal(uniformFor('unknown'), 3);
});

test('landing covers four deterministic scenarios with a chosen peak step', () => {
  assert.deepEqual(LANDING_SCENARIOS, ['normal', 'backlog', 'quarantine', 'source-failure']);
  for (const id of LANDING_SCENARIOS) {
    const step = landingStep(id);
    assert.equal(step.scenario, id);
    assert.equal(step.index, SCENARIO_PEAK_STEP[id]);
    assert.equal(step.stages.length, 5);
    assert.ok(SCENARIO_CHIP[id].length > 0);
    const meta = scenarioMeta(id);
    assert.equal(meta.step, step.index + 1);
    assert.equal(meta.total, stepOf(id).total);
  }
});

test('backlog, quarantine and source-failure peak steps show the defining condition', () => {
  assert.deepEqual(stageUniforms(landingStep('backlog')), [0, 1, 1, 1, 1]);
  assert.deepEqual(stageUniforms(landingStep('quarantine')), [0, 0, 1, 3, 3]);
  assert.deepEqual(stageUniforms(landingStep('source-failure')), [2, 1, 1, 1, 1]);
  assert.deepEqual(stageUniforms(landingStep('normal')), [0, 0, 0, 0, 0]);
  const q = landingStep('quarantine').reconciliation;
  assert.ok(q.quarantined > 0);
  assert.equal(q.received, q.accepted + q.quarantined + q.pending);
});

test('initial landing state reads the backlog at Store with Pebble warning', () => {
  const state = initialLandingState();
  assert.equal(state.scenario, 'backlog');
  assert.equal(state.selected, null);
  assert.equal(focusStage(landingStep('backlog'), state.selected), 1);
  assert.equal(pebbleStateFor(state), 'warning');
  const reading = lumenReading(state);
  assert.equal(reading.stageName, 'Store');
  assert.match(reading.title, /Store is degraded/);
  assert.match(reading.text, /simulated/);
  assert.equal(reading.state, 'warning');
});

test('Pebble state is driven only by real landing signals', () => {
  const base = initialLandingState();
  const pick = (scenario, selected = null) => ({ scenario, selected, recovering: false });
  assert.equal(pebbleStateFor(pick('backlog')), 'warning');
  assert.equal(pebbleStateFor(pick('quarantine')), 'waiting');
  assert.equal(pebbleStateFor(pick('source-failure')), 'failure');
  assert.equal(pebbleStateFor(pick('normal', null)), 'idle');
  assert.equal(pebbleStateFor(pick('normal', 2)), 'explaining');
  assert.equal(pebbleStateFor({ ...base, recovering: true }), 'recovery');
});

test('scenario reducer focuses the stage that matters and flags recovery only after a failure clears', () => {
  const s0 = landingReducer(initialLandingState(), { type: 'SELECT_SCENARIO', scenario: 'source-failure' });
  assert.equal(s0.recovering, false);
  assert.equal(pebbleStateFor(s0), 'failure');
  assert.equal(lumenReading(s0).stageName, 'Collect', 'failure scenario points Pebble at the failed stage');
  const picked = landingReducer(s0, { type: 'SELECT_STAGE', stage: 2 });
  assert.equal(picked.selected, 2);
  assert.equal(lumenReading(picked).stageName, 'Clean');
  const s1 = landingReducer(picked, { type: 'SELECT_SCENARIO', scenario: 'normal' });
  assert.equal(s1.recovering, true);
  assert.equal(pebbleStateFor(s1), 'recovery');
  assert.equal(s1.selected, null, 'a scenario change re-focuses Pebble');
  const s2 = landingReducer(s1, { type: 'SETTLE' });
  assert.equal(s2.recovering, false);
  assert.equal(pebbleStateFor(s2), 'idle', 'settled normal with no selection rests');
  const s3 = landingReducer(s2, { type: 'SELECT_STAGE', stage: 3 });
  assert.equal(s3.selected, 3);
  assert.equal(pebbleStateFor(s3), 'explaining');
  assert.equal(lumenReading(s3).stageName, 'Analyse');
  const r = landingReducer(s3, { type: 'RECOVER' });
  assert.equal(r.scenario, 'normal');
  assert.equal(r.recovering, true);
});

test('the recovery reading quotes the normal step from the engine', () => {
  const reading = lumenReading({ scenario: 'normal', selected: 1, recovering: true });
  assert.equal(reading.state, 'recovery');
  assert.match(reading.title, /coming back/);
  assert.match(reading.text, /simulated/);
});

test('quarantine reading reports the engine reconciliation, not an invented number', () => {
  const reading = lumenReading({ scenario: 'quarantine', selected: 2, recovering: false });
  const rec = landingStep('quarantine').reconciliation;
  assert.match(reading.title, /Clean is degraded/);
  assert.ok(reading.text.includes(`${rec.quarantined} of ${rec.received} received records were quarantined, not dropped.`));
});

test('status chips carry scope and the simulated marker', () => {
  const chips = landingChips(initialLandingState());
  assert.ok(chips[0].label.startsWith('Simulated · '));
  assert.match(chips[0].label, /step \d+ of \d+/);
  assert.match(chips[1].label, /\(simulated\)/);
});

test('focus stage prefers failed, then degraded, then the given selection', () => {
  assert.equal(focusStage(landingStep('source-failure'), null), 0);
  assert.equal(focusStage(landingStep('backlog'), null), 1);
  assert.equal(focusStage(landingStep('normal'), null), 1);
  assert.equal(focusStage(landingStep('normal'), 4), 4);
});

test('projection keeps the five mechanism anchors left-to-right and inside the frame', () => {
  for (const layout of ['desktop', 'tablet']) {
    const pts = labelPositions(layout, 1.6);
    assert.equal(pts.length, 5);
    for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x > pts[i - 1].x, `${layout} anchors ordered`);
    for (const p of pts) {
      assert.ok(p.x > 0.05 && p.x < 0.95, `${layout} x ${p.x}`);
      assert.ok(p.y > 0.4 && p.y < 0.95, `${layout} y ${p.y}`);
    }
  }
  const cam = cameraFor('mobile', 2);
  assert.equal(cam.tx, MECH_X[2]);
  const centre = projectPoint([-0.2, 1.74, 0], cameraFor('desktop', null), 1.6);
  assert.ok(centre && Math.abs(centre.x - 0.5) < 0.01 && Math.abs(centre.y - 0.5) < 0.01, 'camera target projects to frame centre');
});

test('all eight Pebble states are reachable and each comes only from its real signal', () => {
  const reached = new Map();
  const add = (signal, pebble) => { if (!reached.has(pebble)) reached.set(pebble, signal); };
  add('landing: backlog scenario', pebbleStateFor({ scenario: 'backlog', selected: null, recovering: false }));
  add('landing: quarantine scenario', pebbleStateFor({ scenario: 'quarantine', selected: null, recovering: false }));
  add('landing: source-failure scenario', pebbleStateFor({ scenario: 'source-failure', selected: null, recovering: false }));
  add('landing: normal, nothing selected', pebbleStateFor({ scenario: 'normal', selected: null, recovering: false }));
  add('landing: normal, a stage selected', pebbleStateFor({ scenario: 'normal', selected: 2, recovering: false }));
  add('landing: failure just cleared', pebbleStateFor({ scenario: 'normal', selected: null, recovering: true }));
  add('onboarding: nothing chosen yet', onboardingPebble(initialOnboardingState()));
  add('onboarding: sample not validated', onboardingPebble({ ...initialOnboardingState({ kind: 'csv.batch' }), step: 1 }));
  add('onboarding: review step', onboardingPebble({ ...initialOnboardingState({ kind: 'csv.batch', validated: true }), step: 2 }));
  add('onboarding: validation running', onboardingPebble({ ...initialOnboardingState({ kind: 'csv.batch' }), step: 1, validating: true }));
  assert.deepEqual([...reached.keys()].sort(), [...PEBBLE_STATES].sort(), 'every state has a real signal');
  // and the signal -> state map is exact: no other scenario produces failure/warning/recovery.
  assert.equal(pebbleStateFor({ scenario: 'normal', selected: null, recovering: false }), 'idle');
  assert.equal(pebbleStateFor({ scenario: 'quarantine', selected: 3, recovering: false }), 'waiting');
  assert.notEqual(pebbleStateFor({ scenario: 'backlog', selected: 4, recovering: false }), 'failure');
  assert.equal(onboardingPebble({ ...initialOnboardingState({ kind: 'usgs.earthquakes', validated: true }), step: 3, started: true }), 'explaining');
});
