import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildScenario,
  SCENARIOS,
  SCENARIO_IDS,
  STAGE_IDS,
  STAGE_STATES,
  STATE_WORD,
  STATE_TONE,
  seededRandom,
} from '../src/playground/scenarios.ts';
import { createPlayback, playbackReducer, SPEEDS, tickInterval } from '../src/playground/playback.ts';

test('the same scenario always builds the identical steps, records and states', () => {
  for (const id of SCENARIO_IDS) {
    const first = buildScenario(id);
    const second = buildScenario(id);
    assert.deepEqual(first, second, `${id} is not deterministic`);
    assert.equal(first.length, SCENARIOS[id].steps.length);
  }
  assert.notDeepEqual(buildScenario('normal'), buildScenario('backlog'));
});

test('the seeded generator is reproducible and different seeds diverge', () => {
  const a = seededRandom(0x5eed0001);
  const b = seededRandom(0x5eed0001);
  const c = seededRandom(0x5eed0002);
  const seqA = Array.from({ length: 8 }, () => a());
  const seqB = Array.from({ length: 8 }, () => b());
  const seqC = Array.from({ length: 8 }, () => c());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every(value => value >= 0 && value < 1));
});

test('no playground source uses Math.random', async () => {
  for (const file of ['scenarios.ts', 'playback.ts', 'fixtures.ts']) {
    const source = await readFile(new URL(`../src/playground/${file}`, import.meta.url), 'utf8');
    assert.equal(/Math\.random\s*\(/.test(source), false, `${file} uses Math.random`);
  }
});

test('exactly four scenarios, each covering all five stages with every explanation', () => {
  assert.deepEqual(SCENARIO_IDS, ['normal', 'source-failure', 'quarantine', 'backlog']);
  assert.equal(Object.keys(SCENARIOS).length, 4);
  for (const id of SCENARIO_IDS) {
    const scenario = SCENARIOS[id];
    assert.ok(scenario.steps.length >= 6, `${id} needs enough steps to explain recovery`);
    for (const [index, step] of buildScenario(id).entries()) {
      assert.equal(step.index, index);
      assert.equal(step.total, scenario.steps.length);
      assert.equal(step.stages.length, STAGE_IDS.length);
      assert.deepEqual(step.stages.map(stage => stage.id), STAGE_IDS);
      for (const stage of step.stages) {
        assert.ok(STAGE_STATES.includes(stage.state), `${id}/${index}/${stage.id} invalid state`);
        assert.equal(stage.stateWord, STATE_WORD[stage.state]);
        assert.equal(stage.tone, STATE_TONE[stage.state]);
        assert.ok(stage.purpose.length > 10 && stage.dependency.length > 5);
        assert.ok(stage.evidenceSummary.length > 20, `${id}/${index}/${stage.id} evidence summary is a sentence`);
        assert.match(stage.evidencePath, /^(evidence|docs)\//, `${id}/${index}/${stage.id} evidence path points into the repo`);
        assert.match(stage.metricValue, /simulated$/);
        assert.ok(!/\b(?:json|log|md)\b/.test(stage.evidenceSummary), `${id}/${index}/${stage.id} summary is prose, not a path`);
      }
      for (const [name, text] of Object.entries(step.notes)) {
        assert.ok(text.trim().length > 0, `${id}/${index} note ${name} is empty`);
        if (['whatHappened', 'why', 'recovery'].includes(name)) assert.ok(text.length > 15, `${id}/${index} note ${name} is too thin`);
      }
      for (const stage of STAGE_IDS) {
        assert.ok(Number.isInteger(step.counts[stage]) && step.counts[stage] >= 0);
      }
      const { received, accepted, quarantined, pending, validated, processed } = step.reconciliation;
      assert.equal(received, step.counts.store, `${id}/${index} received is what reached validation`);
      assert.equal(accepted, step.counts.clean, `${id}/${index} accepted is what validation kept`);
      assert.equal(validated, accepted + quarantined, `${id}/${index} validated is accepted plus quarantined`);
      assert.equal(received, accepted + quarantined + pending, `${id}/${index} received = accepted + quarantined + pending`);
      assert.ok(pending >= 0, `${id}/${index} pending cannot be negative`);
      assert.ok(quarantined <= received, `${id}/${index} quarantined never exceeds records that reached validation`);
      assert.ok(quarantined <= validated, `${id}/${index} quarantined never exceeds validated records`);
      assert.equal(processed, validated > 0, `${id}/${index} processed flag is true once validation has run`);
      if (!processed) assert.equal(quarantined, 0, `${id}/${index} cannot show a quarantine before validation ran`);
    }
    for (const stage of STAGE_IDS) {
      const counts = buildScenario(id).map(step => step.counts[stage]);
      for (let i = 1; i < counts.length; i += 1) assert.ok(counts[i] >= counts[i - 1], `${id}/${stage} counts go backwards`);
    }
  }
});

test('stage counters are monotonic and quarantine only rises after validation ran', () => {
  for (const id of SCENARIO_IDS) {
    const steps = buildScenario(id);
    for (const stage of STAGE_IDS) {
      for (let i = 1; i < steps.length; i += 1) {
        assert.ok(steps[i].counts[stage] >= steps[i - 1].counts[stage], `${id}/${i}/${stage} counts go backwards`);
      }
    }
    for (const field of ['received', 'accepted', 'quarantined', 'validated']) {
      for (let i = 1; i < steps.length; i += 1) {
        assert.ok(steps[i].reconciliation[field] >= steps[i - 1].reconciliation[field], `${id}/${i} ${field} is not monotonic`);
      }
    }
    for (let i = 1; i < steps.length; i += 1) {
      const prev = steps[i - 1].reconciliation;
      const curr = steps[i].reconciliation;
      if (curr.quarantined > prev.quarantined) {
        assert.ok(curr.validated > prev.validated, `${id}/${i} quarantined rose without validation running`);
      }
    }
  }
});

test('the counter the Founder caught: normal step 3 splits into accepted and pending, not quarantine', () => {
  const step = buildScenario('normal')[2];
  assert.equal(step.title, 'Silver validates and deduplicates');
  const { received, accepted, quarantined, pending } = step.reconciliation;
  assert.deepEqual({ received, accepted, quarantined, pending }, { received: 30, accepted: 12, quarantined: 0, pending: 18 });
  assert.equal(received, accepted + quarantined + pending);
  assert.equal(quarantined, 0, 'the 18 records have not reached Clean yet, so none are quarantined');
});

test('quarantine scenario carries the authored rejects through the identity', () => {
  const steps = buildScenario('quarantine');
  for (let i = 1; i < steps.length; i += 1) {
    assert.ok(steps[i].reconciliation.quarantined >= steps[i - 1].reconciliation.quarantined);
  }
  const last = steps.at(-1).reconciliation;
  assert.equal(last.received, 54);
  assert.equal(last.accepted, 45);
  assert.equal(last.quarantined, 9);
  assert.equal(last.pending, 0);
  assert.equal(last.received, last.accepted + last.quarantined + last.pending);
});

test('every record is labelled, and synthetic records carry no provenance', () => {
  const seen = { RECORDED: 0, SYNTHETIC: 0 };
  for (const id of SCENARIO_IDS) {
    for (const step of buildScenario(id)) {
      assert.equal(step.records.length, step.arriving, `${id}/${step.index} record count must match arrivals`);
      for (const record of step.records) {
        assert.ok(record.label === 'RECORDED' || record.label === 'SYNTHETIC');
        seen[record.label] += 1;
        if (record.label === 'RECORDED') {
          assert.ok(record.provenance?.includes('evidence/captures/'), 'recorded records name their capture');
          assert.equal(record.outcome, 'accepted');
        } else {
          assert.equal(record.provenance, null, 'synthetic records have no provenance');
          assert.ok(record.reason, 'synthetic rejects carry a reason code');
        }
      }
    }
  }
  assert.ok(seen.RECORDED > 0 && seen.SYNTHETIC > 0, 'both origins appear in the fixtures');
});

test('source failure is one direct failure with amber dependants, never all-red', () => {
  const steps = buildScenario('source-failure');
  const outage = steps.find(step => step.stages.find(stage => stage.id === 'collect').state === 'failed');
  assert.ok(outage, 'an outage step exists');
  assert.equal(steps.some(step => step.stages.every(stage => stage.state === 'failed')), false, 'all-red must never happen');
  for (const stage of outage.stages) {
    if (stage.id === 'collect') assert.equal(stage.state, 'failed');
    else assert.notEqual(stage.state, 'failed', `${stage.id} must not fail directly`);
  }
  assert.ok(outage.stages.some(stage => stage.state === 'degraded'), 'dependants are amber');
  assert.equal(steps.at(-1).stages.every(stage => stage.state === 'working'), true, 'the scenario recovers');
});

test('quarantine names reason codes and backlog ends with matching counts', () => {
  const quarantine = buildScenario('quarantine').flatMap(step => step.records).filter(record => record.label === 'SYNTHETIC');
  assert.ok(quarantine.length >= 6);
  assert.ok(new Set(quarantine.map(record => record.reason)).size >= 4, 'several distinct reason codes appear');
  assert.ok(quarantine.every(record => /^E_/.test(record.reason)));
  assert.ok(quarantine.some(record => record.outcome === 'duplicate'));
  assert.ok(quarantine.some(record => record.outcome === 'quarantined'));
  assert.equal(buildScenario('quarantine').some(step => step.stages.find(stage => stage.id === 'clean').state === 'degraded'), true);

  const backlog = buildScenario('backlog');
  assert.ok(backlog.some(step => step.counts.collect - step.counts.deliver > 100), 'a real backlog forms');
  const last = backlog.at(-1).counts;
  assert.deepEqual(new Set(Object.values(last)), new Set([last.collect]), 'all stage counts match when the backlog drains');
});

test('playback controls advance, pause, resume, reset and stop at the end', () => {
  let state = createPlayback('source-failure');
  const total = state.total;
  assert.deepEqual({ index: state.index, playing: state.playing, speed: state.speed, completed: state.completed }, { index: 0, playing: false, speed: 1, completed: false });

  state = playbackReducer(state, { type: 'STEP' });
  assert.equal(state.index, 1);
  state = playbackReducer(state, { type: 'STEP' });
  assert.equal(state.index, 2);

  state = playbackReducer(state, { type: 'PLAY' });
  assert.equal(state.playing, true);
  state = playbackReducer(state, { type: 'PAUSE' });
  assert.equal(state.playing, false);
  state = playbackReducer(state, { type: 'RESUME' });
  assert.equal(state.playing, true);
  state = playbackReducer(state, { type: 'TICK' });
  assert.equal(state.index, 3, 'tick only advances while playing');
  state = playbackReducer(state, { type: 'PAUSE' });
  const paused = playbackReducer(state, { type: 'TICK' });
  assert.equal(paused.index, state.index, 'tick is a no-op while paused');

  state = playbackReducer(state, { type: 'RESET' });
  assert.deepEqual({ index: state.index, playing: state.playing, completed: state.completed }, { index: 0, playing: false, completed: false });

  state = playbackReducer(state, { type: 'SET_SPEED', speed: 2 });
  assert.equal(state.speed, 2);
  assert.equal(state.completed, false);

  state = playbackReducer(state, { type: 'SELECT_SCENARIO', scenario: 'backlog' });
  assert.equal(state.scenario, 'backlog');
  assert.equal(state.index, 0);
  assert.equal(state.total, SCENARIOS.backlog.steps.length);
  assert.equal(state.speed, 2, 'speed survives a scenario change');

  let forward = { ...createPlayback('normal'), index: total - 1 };
  forward = playbackReducer(forward, { type: 'STEP' });
  assert.deepEqual({ index: forward.index, completed: forward.completed, playing: forward.playing }, { index: total - 1, completed: true, playing: false });
  const restarted = playbackReducer(forward, { type: 'PLAY' });
  assert.deepEqual({ index: restarted.index, playing: restarted.playing, completed: restarted.completed }, { index: 0, playing: true, completed: false });
  assert.ok(SPEEDS.every(speed => tickInterval(speed) > 0));
  assert.ok(tickInterval(2) < tickInterval(1) && tickInterval(1) < tickInterval(0.5));
});

test('the scrubber seeks to a real step index and clamps inside the scenario', () => {
  let state = createPlayback('normal');
  state = playbackReducer(state, { type: 'SEEK', index: 3 });
  assert.equal(state.index, 3);
  assert.equal(state.completed, false);
  assert.equal(state.playing, false);
  state = playbackReducer(state, { type: 'SEEK', index: -5 });
  assert.equal(state.index, 0, 'negative seeks clamp to the first step');
  state = playbackReducer(state, { type: 'SEEK', index: 999 });
  assert.equal(state.index, state.total - 1, 'over-range seeks clamp to the last step');
  assert.equal(state.completed, true);
  assert.equal(state.playing, false);
  const resumed = playbackReducer({ ...state, index: 2 }, { type: 'PLAY' });
  assert.equal(resumed.playing, true);
  assert.equal(playbackReducer(resumed, { type: 'SEEK', index: 4 }).index, 4, 'seeking while playing lands on the requested step');
});

test('the same action sequence from the same seed yields identical playback state', () => {
  const run = () => {
    let state = createPlayback('quarantine');
    for (const action of [{ type: 'PLAY' }, { type: 'TICK' }, { type: 'TICK' }, { type: 'PAUSE' }, { type: 'RESUME' }, { type: 'TICK' }, { type: 'SET_SPEED', speed: 2 }, { type: 'TICK' }]) {
      state = playbackReducer(state, action);
    }
    return { ...state, steps: buildScenario(state.scenario).slice(0, state.index + 1) };
  };
  assert.deepEqual(run(), run());
});
