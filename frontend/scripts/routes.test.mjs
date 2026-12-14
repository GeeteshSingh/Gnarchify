import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromHash, hashForScreen, readHash, hashQuery, WORKSPACE_ROUTES, playgroundViewFromHash, playgroundHash } from '../src/routes.ts';

test('route `/` (no fragment) is the landing page', () => {
  assert.equal(screenFromHash(''), 'landing');
  assert.equal(screenFromHash('#'), 'landing');
  assert.equal(screenFromHash('#/'), 'landing');
});

test('playground resolves with and without a leading slash', () => {
  assert.equal(screenFromHash('#playground'), 'playground');
  assert.equal(screenFromHash('#/playground'), 'playground');
});

test('every workspace deep link keeps resolving', () => {
  for (const route of WORKSPACE_ROUTES) {
    assert.equal(screenFromHash(`#${route}`), route, route);
  }
  assert.equal(WORKSPACE_ROUTES.length, 11);
  for (const route of ['home', 'quarantine', 'quality', 'consumers', 'source']) assert.ok(WORKSPACE_ROUTES.includes(route), route);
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

test('the architecture checker is a playground sub-view at #playground/architecture', () => {
  assert.equal(screenFromHash('#playground/architecture'), 'playground');
  assert.equal(playgroundViewFromHash('#playground'), 'walkthrough');
  assert.equal(playgroundViewFromHash('#playground/architecture'), 'architecture');
  assert.equal(playgroundViewFromHash('#/playground/architecture'), 'architecture');
  assert.equal(playgroundViewFromHash('#overview'), 'walkthrough');
});

test('playgroundHash round-trips each sub-view', () => {
  assert.equal(playgroundHash('walkthrough'), 'playground');
  assert.equal(playgroundHash('architecture'), 'playground/architecture');
  assert.equal(playgroundViewFromHash(`#${playgroundHash('architecture')}`), 'architecture');
});

test('hash queries resolve for source detail and filtered explorer', () => {
  assert.equal(screenFromHash('#source?id=abc'), 'source');
  assert.equal(hashQuery('#source?id=abc', 'id'), 'abc');
  assert.equal(screenFromHash('#explore?source=usgs.earthquake.summary'), 'explore');
  assert.equal(hashQuery('#explore?source=usgs.earthquake.summary', 'source'), 'usgs.earthquake.summary');
  assert.equal(hashQuery('#explore', 'source'), null);
});
