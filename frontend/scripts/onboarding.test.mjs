import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ONBOARDING_KINDS, ONBOARDING_CAPS, initialOnboardingState, onboardingReducer,
  canContinue, canEnterStep, onboardingPebble, onboardingLumen, validateSample, onboardingFromQuery,
  sampleOutcome, KIND_START, KIND_REJECT,
} from '../src/lens/onboarding-model.ts';

test('three supported source kinds only', () => {
  assert.deepEqual(ONBOARDING_KINDS, ['wikimedia.recentchange', 'usgs.earthquakes', 'csv.batch']);
  assert.equal(ONBOARDING_CAPS.maxDocumentBytes, 1024 * 1024);
  assert.equal(ONBOARDING_CAPS.maxRows, 1000);
  assert.equal(ONBOARDING_CAPS.maxColumns, 64);
  assert.equal(ONBOARDING_CAPS.maxField, 4096);
});

test('the wizard cannot advance past a missing kind or an unvalidated sample', () => {
  let s = initialOnboardingState();
  assert.equal(canContinue(s), false);
  s = onboardingReducer(s, { type: 'NEXT' });
  assert.equal(s.step, 0, 'NEXT without a kind is a no-op');
  s = onboardingReducer(s, { type: 'PICK_KIND', kind: 'csv.batch' });
  assert.equal(canContinue(s), true);
  s = onboardingReducer(s, { type: 'NEXT' });
  assert.equal(s.step, 1);
  assert.equal(canContinue(s), false, 'cannot continue from Validate before validation');
  s = onboardingReducer(s, { type: 'NEXT' });
  assert.equal(s.step, 1, 'NEXT without validation is a no-op');
  assert.equal(canEnterStep(s, 2), false);
  s = onboardingReducer(s, { type: 'RUN_VALIDATE' });
  assert.equal(s.validating, true);
  assert.equal(onboardingPebble(s), 'processing');
  assert.equal(canContinue(s), false, 'no continue while validating');
  s = onboardingReducer(s, { type: 'VALIDATE_DONE' });
  assert.equal(s.validated, true);
  assert.equal(onboardingPebble(s), 'explaining');
  s = onboardingReducer(s, { type: 'NEXT' });
  assert.equal(s.step, 2);
  assert.equal(onboardingPebble(s), 'validating');
  s = onboardingReducer(s, { type: 'NEXT' });
  assert.equal(s.step, 3);
  assert.equal(onboardingPebble(s), 'waiting');
  s = onboardingReducer(s, { type: 'START' });
  assert.equal(s.started, true);
  assert.equal(onboardingPebble(s), 'explaining');
});

test('changing the kind invalidates a previous validation', () => {
  let s = initialOnboardingState({ kind: 'wikimedia.recentchange', validated: true });
  assert.equal(s.validated, true);
  s = onboardingReducer(s, { type: 'PICK_KIND', kind: 'usgs.earthquakes' });
  assert.equal(s.validated, false);
  assert.equal(s.started, false);
});

test('Pebble reads idle, waiting, validating, processing, explaining across the wizard', () => {
  assert.equal(onboardingPebble(initialOnboardingState()), 'idle');
  const picked = onboardingReducer(initialOnboardingState(), { type: 'PICK_KIND', kind: 'usgs.earthquakes' });
  assert.equal(onboardingPebble(picked), 'explaining');
  assert.equal(onboardingLumen(initialOnboardingState()).title, 'No source selected');
  assert.match(onboardingLumen(initialOnboardingState()).text, /never connects to a URL/);
});

test('validation checklist is derived from the fixture and the real caps', () => {
  for (const kind of ONBOARDING_KINDS) {
    const checks = validateSample(kind);
    assert.equal(checks.length, 5);
    assert.ok(checks.every(c => c.ok), `${kind} recorded sample validates`);
    assert.ok(checks.some(c => c.note.includes('4,096 chars per field')));
    assert.ok(checks[1].note.includes('recorded rows read'));
  }
});

test('deep-link query seeds the wizard deterministically', () => {
  const s = onboardingFromQuery('2', 'usgs.earthquakes', null);
  assert.equal(s.step, 2);
  assert.equal(s.kind, 'usgs.earthquakes');
  assert.equal(s.validated, true);
  const s0 = onboardingFromQuery('0', 'not-a-kind', null);
  assert.equal(s0.step, 0);
  assert.equal(s0.kind, null);
  const sBad = onboardingFromQuery('9', null, null);
  assert.equal(sBad.step, 0);
});


test('sample counts carry their scope and never claim anything was ingested', () => {
  for (const kind of ONBOARDING_KINDS) {
    const counts = sampleOutcome(kind);
    assert.ok(counts.validated > 0);
    assert.equal(counts.accepted, counts.validated, 'recorded sample rows are valid rows');
    assert.equal(counts.rejected, 0);
    assert.equal(counts.previewed, 0, 'the preview starts nothing');
    assert.match(counts.scope, /preview only, nothing ingested/);
    assert.match(counts.scope, /recorded sample rows/);
  }
});

test('the wizard explains the source the person picked', () => {
  for (const kind of ONBOARDING_KINDS) {
    assert.ok(KIND_START[kind].length > 30, kind);
    assert.ok(KIND_REJECT[kind].length > 30, kind);
  }
  const starts = new Set(ONBOARDING_KINDS.map(kind => KIND_START[kind]));
  assert.equal(starts.size, ONBOARDING_KINDS.length, 'each kind has its own start explanation');
});
