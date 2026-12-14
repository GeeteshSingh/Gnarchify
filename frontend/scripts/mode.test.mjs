import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODE_LABEL, MODE_EXPLANATION, modeFromIngest, modeDescription } from '../src/mode.ts';

test('every mode has an uppercase label and a plain-language explanation', () => {
  for (const mode of ['live', 'recorded', 'simulation']) {
    assert.equal(MODE_LABEL[mode], mode.toUpperCase());
    assert.ok(MODE_EXPLANATION[mode].length > 20, `${mode} needs a real explanation`);
    assert.doesNotMatch(MODE_EXPLANATION[mode], /guaranteed/i);
  }
});

test('the ingest state maps to a mode without guessing', () => {
  assert.equal(modeFromIngest('live'), 'live');
  assert.equal(modeFromIngest('idle'), 'live');
  assert.equal(modeFromIngest('replay'), 'recorded');
});

test('the indicator description names the mode, its basis and the explanation', () => {
  const described = modeDescription('live', 'operator set');
  assert.match(described, /^LIVE · operator set/);
  assert.ok(described.endsWith(MODE_EXPLANATION.live));

  const noBasis = modeDescription('simulation');
  assert.match(noBasis, /^SIMULATION/);
  assert.ok(noBasis.endsWith(MODE_EXPLANATION.simulation));
});

test('simulation is never described as a live or production measurement', () => {
  const text = modeDescription('simulation', 'example data');
  assert.match(text, /never a live measurement|production claim|illustrative/i);
  assert.doesNotMatch(text, /right now/);
});
