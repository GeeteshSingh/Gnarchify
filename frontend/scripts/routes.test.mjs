import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromHash, hashForScreen, readHash, WORKSPACE_ROUTES } from '../src/routes.ts';

test('route `/` (no fragment) is the landing page', () => {
  assert.equal(screenFromHash(''), 'landing');
  assert.equal(screenFromHash('#'), 'landing');
  assert.equal(screenFromHash('#/'), 'landing');
});

test('playground resolves with and without a leading slash', () => {
  assert.equal(screenFromHash('#playground'), 'playground');
  assert.equal(screenFromHash('#/playground'), 'playground');
});

test('all six workspace deep links keep resolving', () => {
  for (const route of WORKSPACE_ROUTES) {
    assert.equal(screenFromHash(`#${route}`), route, route);
  }
  assert.equal(WORKSPACE_ROUTES.length, 6);
});

test('the historical replay hash still resolves to the recorded-runs screen', () => {
  assert.equal(screenFromHash('#replay'), 'replay');
});

test('an unknown hash falls back to the landing page, never a workspace screen', () => {
  assert.equal(screenFromHash('#does-not-exist'), 'landing');
});

test('hashForScreen round-trips every screen, landing is the empty fragment', () => {
  assert.equal(hashForScreen('landing'), '');
  assert.equal(hashForScreen('playground'), 'playground');
  for (const route of WORKSPACE_ROUTES) {
    assert.equal(hashForScreen(route), route);
    assert.equal(screenFromHash(`#${hashForScreen(route)}`), route);
  }
});

test('readHash strips one leading # and one leading slash only', () => {
  assert.equal(readHash('#overview'), 'overview');
  assert.equal(readHash('#/overview'), 'overview');
  assert.equal(readHash('overview'), 'overview');
});
