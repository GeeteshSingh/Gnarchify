import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { needsRuntimeExplanation, RUNTIME_START_COMMANDS, PUBLIC_ALTERNATIVES, RUNTIME_DOCS } from '../src/runtime.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the public host branch is taken only when the probe failed and no mode ever arrived', () => {
  assert.equal(needsRuntimeExplanation({ state: null, unavailable: true }), true);
  assert.equal(needsRuntimeExplanation({ state: null, unavailable: false }), false);
  assert.equal(needsRuntimeExplanation({ state: { dataMode: 'live' }, unavailable: true }), false);
  assert.equal(needsRuntimeExplanation({ state: { dataMode: 'idle' }, unavailable: false }), false);
});

test('every start command is a copy of the documented local run, not a paraphrase', () => {
  assert.equal(RUNTIME_START_COMMANDS.length, 3);
  assert.match(RUNTIME_START_COMMANDS[0], /^python3 -m venv /);
  assert.match(RUNTIME_START_COMMANDS[1], /\/bin\/pip install -r requirements\.txt$/);
  assert.match(RUNTIME_START_COMMANDS[2], /^LIVELENS_PROJECT=\S+ \S+\/python scripts\/local_up\.py$/);
  const readme = read('README.md');
  for (const part of ['python3 -m venv .venv', '.venv/bin/pip install -r requirements.txt', '.venv/bin/python scripts/local_up.py', 'LIVELENS_PROJECT=']) {
    assert.ok(readme.includes(part), `README no longer documents: ${part}`);
  }
  assert.ok(RUNTIME_START_COMMANDS[2].includes('.venv/bin/python scripts/local_up.py'));
  for (const command of RUNTIME_START_COMMANDS) assert.ok(!command.includes('~/.capy') && !command.includes('/home/'), 'start commands must not reference a developer-machine path');
  assert.ok(existsSync(`${root}scripts/local_up.py`), 'scripts/local_up.py is missing');
});

test('the documented reference docs exist in the repository', () => {
  for (const doc of RUNTIME_DOCS) assert.ok(existsSync(`${root}${doc}`), `${doc} is missing`);
});

test('the recorded run is offered with no runtime, and points at the replay route', () => {
  const recorded = PUBLIC_ALTERNATIVES.find(item => item.hash === '#replay');
  assert.ok(recorded, 'no recorded-run alternative');
  assert.equal(new Set(PUBLIC_ALTERNATIVES.map(item => item.hash)).size, PUBLIC_ALTERNATIVES.length);
  assert.ok(PUBLIC_ALTERNATIVES.some(item => item.hash === '#playground'));
  assert.ok(PUBLIC_ALTERNATIVES.some(item => item.hash === '#playground/architecture'));
});
