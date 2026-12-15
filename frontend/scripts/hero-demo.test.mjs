import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeStageId,
  createHeroDemo,
  DEGRADABLE_STAGE,
  HERO_STAGE_COUNT,
  HERO_TICK_MS,
  heroDemoReducer,
} from '../src/heroDemo.ts';

test('the hero demo starts paused at the first stage with nothing degraded', () => {
  const state = createHeroDemo();
  assert.deepEqual(state, { index: 0, playing: false, degraded: false });
  assert.equal(activeStageId(state), 'collect');
});

test('play, tick and step advance through all five stages and wrap', () => {
  let state = heroDemoReducer(createHeroDemo(), { type: 'PLAY' });
  assert.equal(state.playing, true);
  const seen = [];
  for (let i = 0; i < HERO_STAGE_COUNT; i += 1) {
    seen.push(activeStageId(state));
    state = heroDemoReducer(state, { type: 'TICK' });
  }
  assert.deepEqual(seen, ['collect', 'store', 'clean', 'analyse', 'deliver']);
  assert.equal(activeStageId(state), 'collect', 'tick wraps back to the first stage');

  const stepped = heroDemoReducer(state, { type: 'STEP' });
  assert.equal(stepped.index, 1);
  assert.equal(stepped.playing, false, 'an explicit step pauses playback');
});

test('tick does nothing while paused', () => {
  const paused = createHeroDemo();
  assert.deepEqual(heroDemoReducer(paused, { type: 'TICK' }), paused);
});

test('the single degrade control toggles exactly the Clean stage and reset clears it', () => {
  assert.equal(DEGRADABLE_STAGE, 'clean');
  let state = createHeroDemo();
  assert.equal(state.degraded, false);
  state = heroDemoReducer(state, { type: 'TOGGLE_DEGRADE' });
  assert.equal(state.degraded, true);
  state = heroDemoReducer(state, { type: 'TOGGLE_DEGRADE' });
  assert.equal(state.degraded, false);
  state = heroDemoReducer(heroDemoReducer(state, { type: 'TOGGLE_DEGRADE' }), { type: 'RESET' });
  assert.deepEqual(state, { index: 0, playing: false, degraded: false });
});

test('the same action sequence is deterministic and the tick interval is positive', () => {
  const run = () => {
    let state = createHeroDemo();
    for (const action of [{ type: 'PLAY' }, { type: 'TICK' }, { type: 'TICK' }, { type: 'TOGGLE_DEGRADE' }, { type: 'PAUSE' }, { type: 'TICK' }]) {
      state = heroDemoReducer(state, action);
    }
    return state;
  };
  assert.deepEqual(run(), run());
  assert.ok(HERO_TICK_MS > 0);
});
