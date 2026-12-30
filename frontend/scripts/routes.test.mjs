import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenFromHash, hashForScreen, readHash, hashQuery, WORKSPACE_ROUTES, playgroundViewFromHash, playgroundHash, routeIdentity, documentTitle, foldedHash, FOLDED_HASHES } from '../src/routes.ts';

test('route `/` (no fragment) is the landing page', () => {
  assert.equal(screenFromHash(''), 'landing');
  assert.equal(screenFromHash('#'), 'landing');
  assert.equal(screenFromHash('#/'), 'landing');
});

test('playground resolves with and without a leading slash', () => {
  assert.equal(screenFromHash('#playground'), 'playground');
  assert.equal(screenFromHash('#/playground'), 'playground');
  assert.equal(screenFromHash('#playground?scenario=source-failure'), 'playground');
  assert.equal(playgroundViewFromHash('#playground?scenario=source-failure'), 'walkthrough');
});

test('onboarding resolves with and without a query', () => {
  assert.equal(screenFromHash('#onboarding'), 'onboarding');
  assert.equal(screenFromHash('#/onboarding'), 'onboarding');
  assert.equal(screenFromHash('#onboarding?step=2&kind=csv.batch'), 'onboarding');
  assert.equal(hashForScreen('onboarding'), 'onboarding');
  assert.equal(hashQuery('#onboarding?step=2', 'step'), '2');
  assert.equal(documentTitle('onboarding', '#onboarding'), 'Onboarding — LiveLens');
});

test('the pipeline laboratory resolves at #lab', () => {
  assert.equal(screenFromHash('#lab'), 'lab');
  assert.equal(screenFromHash('#/lab'), 'lab');
  assert.equal(hashForScreen('lab'), 'lab');
  assert.equal(documentTitle('lab', '#lab'), 'Pipeline laboratory — LiveLens');
  assert.equal(routeIdentity('lab', '#lab'), 'lab');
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

import { PRIMARY_NAV, ADVANCED_NAV, activeNavId, isAdvancedRoute } from '../src/routes.ts';

test('primary rail is in the required order and names', () => {
  assert.deepEqual(PRIMARY_NAV.map(i => i.label), ['Overview', 'Sources', 'Data Journey', 'Explore Data', 'Alerts', 'Recorded Runs']);
  assert.deepEqual(PRIMARY_NAV.map(i => i.id), ['home', 'sources', 'pipeline', 'explore', 'alerts', 'replay']);
});

test('advanced group holds the three evidence screens and nothing primary', () => {
  assert.deepEqual(ADVANCED_NAV.map(i => i.id), ['quarantine', 'quality', 'consumers']);
  for (const item of ADVANCED_NAV) assert.ok(!PRIMARY_NAV.some(p => p.id === item.id), item.id);
});

test('every workspace screen except source detail is reachable from the rail model', () => {
  const reachable = new Set([...PRIMARY_NAV, ...ADVANCED_NAV].map(i => i.id));
  for (const route of WORKSPACE_ROUTES) {
    if (route === 'source' || route === 'overview') continue;
    assert.ok(reachable.has(route), `unreachable: ${route}`);
  }
});

test('secondary screens keep their parent lit and advanced routes are detected', () => {
  assert.equal(activeNavId('source'), 'sources');
  assert.equal(activeNavId('overview'), 'home');
  assert.equal(isAdvancedRoute('quarantine'), true);
  assert.equal(isAdvancedRoute('quality'), true);
  assert.equal(isAdvancedRoute('consumers'), true);
  assert.equal(isAdvancedRoute('home'), false);
  assert.equal(isAdvancedRoute('pipeline'), false);
});

test('every route change has its own entrance identity, including the checker', () => {
  assert.equal(routeIdentity('playground', '#playground'), 'playground/walkthrough');
  assert.equal(routeIdentity('playground', '#playground/architecture'), 'playground/architecture');
  assert.notEqual(routeIdentity('playground', '#playground'), routeIdentity('playground', '#playground/architecture'));
  assert.equal(routeIdentity('landing', ''), 'landing');
  for (const route of WORKSPACE_ROUTES) assert.equal(routeIdentity(route, `#${route}`), route, route);
});

test('every route has a distinct, non-empty document title', () => {
  const seen = new Map();
  const entries = [['landing', ''], ['playground', '#playground'], ['playground', '#playground/architecture'], ...WORKSPACE_ROUTES.map(r => [r, `#${r}`])];
  for (const [screen, hash] of entries) {
    const title = documentTitle(screen, hash);
    assert.ok(title && title.includes('LiveLens'), `${screen} ${hash}: ${title}`);
    assert.ok(!seen.has(title), `duplicate title for ${screen} ${hash}: ${title} (also ${seen.get(title)})`);
    seen.set(title, `${screen} ${hash}`);
  }
  assert.equal(documentTitle('landing', ''), 'LiveLens — pipeline observability walkthrough');
  assert.equal(documentTitle('playground', '#playground/architecture'), 'Architecture checker — LiveLens');
  assert.equal(documentTitle('replay', '#replay'), 'Recorded runs — LiveLens');
});

test('the V1 duplicate workspace hashes fold onto the V2 workspace', () => {
  assert.equal(foldedHash('#home'), 'ws');
  assert.equal(foldedHash('#overview'), 'ws');
  assert.equal(foldedHash('#sources'), 'ws?view=sources');
  assert.equal(foldedHash('#quarantine'), 'ws?view=quarantine');
  assert.equal(foldedHash('#alerts'), 'ws?view=alerts');
  assert.equal(Object.keys(FOLDED_HASHES).length, 5);
});

test('hashes with no V2 replacement are not folded', () => {
  for (const hash of ['#playground', '#playground/architecture', '#replay', '#source?id=x', '#pipeline', '#quality', '#consumers', '#explore', '#lab', '#ws', '#onboarding', '']) {
    assert.equal(foldedHash(hash), null, hash);
  }
});
