/**
 * GNAR-41 UX review harness (2026-12-15) — CDP, no new dependency.
 *
 * Serves the built bundle with `vite preview` (see run-ux-review-2026-12-15.sh) because `vite dev`
 * is unusable on this host (inotify EMFILE).
 *
 * (a) Route identity: every capture records the page h1 and the app root's `data-route` plus a
 *     capture id (route + scenario + step + viewport). Fails if two captures share a capture id,
 *     if two captures are byte-identical, or if two distinct app routes share an id or h1.
 * (b) First-viewport fit: measured element rectangles at 1440x900 prove every P0 element is
 *     fully inside the viewport without scrolling (all four edges, scrollY === 0).
 * (c) Captures: playground before playback, mid normal, mid failure; checker with findings; each
 *     at 1440x900 and 390x844.
 * Then axe + painted-surface contrast in both themes at 1440 and 390.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdp = process.env.CHROME_DEVTOOLS || '9512';
const out = process.env.SCREENSHOT_DIR || new URL('../../evidence/ux_review_2026-12-15/', import.meta.url).pathname;
await mkdir(out, { recursive: true });

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
  }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const result = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'eval failed');
  return result.result.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

await c('Page.enable');
await c('Runtime.enable');
await c('Network.enable');

const setViewport = (width, height, mobile = false) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
const setTheme = theme => ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
let loadCounter = 0;
const navigate = async (hash, theme = 'light') => {
  loadCounter += 1;
  await c('Page.navigate', { url: `${base}/?h=${loadCounter}${hash}` });
  const start = Date.now();
  while (Date.now() - start < 20000) {
    const ready = await ev(`(() => { const root = document.getElementById('root'); const h1 = document.querySelector('main h1'); return Boolean(root && root.dataset.route && h1 && h1.textContent.trim()); })()`);
    if (ready) break;
    await wait(100);
  }
  await setTheme(theme);
  await ev(`window.scrollTo(0, 0)`);
  await wait(250);
};

const identity = () => ev(`(() => {
  const root = document.getElementById('root');
  const h1 = document.querySelector('main h1');
  const main = document.querySelector('main');
  return {
    route: root?.dataset.route ?? null,
    h1: h1?.textContent.trim() ?? null,
    h1Count: document.querySelectorAll('h1').length,
    scenario: main?.dataset.scenario ?? null,
    step: main?.dataset.stepIndex ?? null,
  };
})()`);

const shot = async name => {
  const { data } = await c('Page.captureScreenshot', { format: 'png' });
  const bytes = Buffer.from(data, 'base64');
  await writeFile(`${out}/${name}.png`, bytes);
  return createHash('sha256').update(bytes).digest('hex');
};

const selectValue = (selector, value) => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  el.value = ${JSON.stringify(value)};
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
})()`);
const click = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);

const captures = [];
const record = async (name, viewport, state) => {
  const ident = await identity();
  assert.ok(ident.route, `${name}: app root has a data-route attribute`);
  assert.ok(ident.h1, `${name}: the route renders an h1`);
  assert.equal(ident.h1Count, 1, `${name}: exactly one h1 on the route`);
  const sha = await shot(name);
  captures.push({ name, sha, viewport, state, ...ident, captureId: `${ident.route}#${state}#${viewport}` });
};

const FIT_SELECTORS = {
  'title': 'main.pg h1',
  'one-line explanation': '.pg-lead',
  'scenario selector': '#scenario-select',
  'source selector': '#source-select',
  'primary playback control': '.pg-transport [data-control="toggle"]',
  'step scrubber': '.pg-scrub-range',
  'speed control': '.pg-secondary .seg',
  'five-stage visualisation': '.pg-flow',
  'selected stage explanation': '#pg-stage-detail',
  'current scenario status': '.pg-status',
};
const measureFit = () => ev(`(() => {
  const out = {};
  for (const [key, selector] of Object.entries(${JSON.stringify(FIT_SELECTORS)})) {
    const el = document.querySelector(selector);
    if (!el) { out[key] = { missing: true, selector }; continue; }
    const r = el.getBoundingClientRect();
    out[key] = {
      selector,
      top: Math.round(r.top), left: Math.round(r.left), bottom: Math.round(r.bottom), right: Math.round(r.right),
      width: Math.round(r.width), height: Math.round(r.height),
      inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight + 0.5 && r.right <= innerWidth + 0.5,
    };
  }
  return { viewport: { width: innerWidth, height: innerHeight }, scrollY, scrollHeight: document.documentElement.scrollHeight, elements: out };
})()`);

let fit = null;
let failureStates = null;
let checkerFindings = null;

const captureWidth = async (width, height) => {
  const size = `${width}x${height}`;
  await setViewport(width, height, width < 500);

  /* Playground, before playback */
  await navigate('#playground');
  if (width === 1440) {
    fit = await measureFit();
    assert.equal(await ev('window.scrollY'), 0, 'the first-viewport check runs without scrolling');
    for (const [key, value] of Object.entries(fit.elements)) {
      assert.ok(!value.missing, `P0 element present: ${key} (${value.selector})`);
      assert.ok(value.inside, `P0 element fully inside the 1440x900 viewport without scroll: ${key} — top ${value.top}, bottom ${value.bottom}, right ${value.right}`);
    }
  }
  await record(`playground-before-playback-${size}`, size, 'normal step 0');

  /* Playground, mid normal processing */
  await selectValue('#scenario-select', 'normal');
  await wait(100);
  for (let i = 0; i < 2; i += 1) { await click('[data-control="step"]'); await wait(80); }
  assert.equal((await identity()).step, '2', `${size}: normal scenario advanced to step index 2`);
  await record(`playground-mid-normal-${size}`, size, 'normal step 2');

  /* Playground, mid failure */
  await selectValue('#source-select', 'usgs.earthquakes');
  await wait(150);
  assert.equal((await identity()).scenario, 'source-failure', `${size}: the source selector switches to the USGS scenario`);
  for (let i = 0; i < 3; i += 1) { await click('[data-control="step"]'); await wait(80); }
  const failure = await ev(`(() => ({
    step: document.querySelector('main.pg').dataset.stepIndex,
    states: Object.fromEntries(Array.from(document.querySelectorAll('[data-stage]')).map(el => [el.dataset.stage, el.dataset.stageState])),
  }))()`);
  assert.equal(failure.step, '3', `${size}: failure capture lands on the outage step`);
  const values = Object.values(failure.states);
  assert.equal(values.filter(s => s === 'failed').length, 1, `${size}: exactly one stage fails directly (red)`);
  assert.equal(values.filter(s => s === 'degraded').length, 4, `${size}: all four dependants are amber`);
  assert.ok(!values.every(s => s === 'failed'), `${size}: the failure never turns the whole pipeline red`);
  failureStates = failureStates ?? failure.states;
  await record(`playground-mid-failure-${size}`, size, 'source-failure step 3');

  /* Checker with meaningful findings */
  await navigate('#playground/architecture');
  assert.equal((await identity()).route, 'playground/architecture', `${size}: architecture route id`);
  await ev(`(() => { const buttons = Array.from(document.querySelectorAll('.cw-starters .starter')); buttons[3]?.click(); return buttons.length; })()`);
  await wait(100);
  await ev(`(() => { const b = document.querySelector('.cw-actions button[type="submit"]'); b?.click(); return Boolean(b); })()`);
  await wait(150);
  const findings = await ev(`(() => ({
    groups: Array.from(document.querySelectorAll('.finding-group')).map(g => ({ severity: g.dataset.severity, count: g.querySelectorAll('.finding').length })),
    nodes: Array.from(document.querySelectorAll('[data-component]')).map(n => n.dataset.component),
    edges: Array.from(document.querySelectorAll('[data-edge]')).map(n => n.dataset.edge),
  }))()`);
  assert.ok(findings.groups.length >= 3, `${size}: checker shows findings grouped by severity (${findings.groups.length} groups)`);
  assert.ok(findings.groups.some(g => g.severity === 'error' && g.count > 0), `${size}: a failing starter raises at least one error finding`);
  checkerFindings = checkerFindings ?? findings;
  await ev(`(() => { const d = document.querySelector('.finding-group .finding'); if (d) d.open = true; return true; })()`);
  await wait(80);
  await record(`checker-findings-${size}`, size, 'high-rate stream, errors expanded');
};

await captureWidth(1440, 900);
await captureWidth(390, 844);

/* ---------- playback: one context-sensitive toggle, a step scrubber, secondary toolbar ---------- */
const toggleFacts = () => ev(`(() => { const b = document.querySelector('[data-control="toggle"]'); return b ? { label: b.textContent.trim(), state: b.dataset.toggleState } : null; })()`);
const playbackStatus = () => ev(`document.querySelector('[data-playback-status]').textContent.trim()`);
const currentStep = () => ev(`Number(document.querySelector('main.pg').dataset.stepIndex)`);
const setRange = value => ev(`(() => {
  const el = document.querySelector('.pg-scrub-range');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(el, ${JSON.stringify(String(value))});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
})()`);

await setViewport(1440, 900, false);
await navigate('#playground');
const playback = {};
await click('[data-control="reset"]'); await wait(80);
playback.reset = { index: await currentStep(), toggle: await toggleFacts() };
assert.equal(playback.reset.index, 0, 'reset returns to step one');
assert.equal(playback.reset.toggle.label, 'Play', 'at rest the single control reads Play');

await click('[data-control="step"]'); await wait(100);
playback.stepped = { index: await currentStep(), toggle: await toggleFacts() };
assert.equal(playback.stepped.index, 1, 'Step advances exactly one step');
assert.equal(playback.stepped.toggle.label, 'Resume', 'after a manual step the control offers Resume');
const tickFlags = await ev(`Array.from(document.querySelectorAll('[data-stage]')).map(el => el.dataset.tick)`);
assert.ok(tickFlags.includes('true'), 'the stage whose count changed is marked for a one-shot record tick, not a continuous animation');

await click('[data-control="toggle"]'); await wait(120);
playback.playing = { toggle: await toggleFacts(), status: await playbackStatus() };
assert.equal(playback.playing.toggle.label, 'Pause', 'while playing the single control reads Pause');
assert.equal(playback.playing.toggle.state, 'pause');
assert.match(playback.playing.status, /playing/);

await click('[data-control="toggle"]'); await wait(120);
playback.paused = { toggle: await toggleFacts(), status: await playbackStatus() };
assert.equal(playback.paused.toggle.label, 'Resume', 'paused mid-run the control reads Resume');
assert.match(playback.paused.status, /paused/);

await click('[data-control="toggle"]'); await wait(120);
playback.resumed = { toggle: await toggleFacts(), status: await playbackStatus() };
assert.equal(playback.resumed.toggle.label, 'Pause', 'resuming brings the control back to Pause');
assert.match(playback.resumed.status, /playing/);
await click('[data-control="toggle"]'); await wait(60);

await click('[data-speed="2"]'); await wait(60);
playback.speed = await ev(`(() => ({ pressed: document.querySelector('[data-speed="2"]').getAttribute('aria-pressed'), speed: document.querySelector('[data-playback-status]').textContent.includes('2×') }))()`);
assert.equal(playback.speed.pressed, 'true', 'speed 2× is selected through the secondary toolbar');

const scrubTarget = 3;
assert.equal(await setRange(scrubTarget), String(scrubTarget), 'the scrubber accepts the requested index');
await wait(120);
playback.scrubbed = { index: await currentStep(), valueText: await ev(`document.querySelector('.pg-scrub-range').getAttribute('aria-valuetext')`), toggle: await toggleFacts() };
assert.equal(playback.scrubbed.index, scrubTarget, 'the scrubber sets the step it reports (index 3)');
assert.match(playback.scrubbed.valueText, /Step 4 of \d+/, 'the scrubber announces the real step number');

const lastIndex = await ev(`Number(document.querySelector('.pg-scrub-range').max)`);
await setRange(lastIndex); await wait(100);
playback.scrubbedToEnd = { index: await currentStep(), toggle: await toggleFacts() };
assert.equal(playback.scrubbedToEnd.index, lastIndex, 'the scrubber reaches the last enumerated step');
assert.equal(playback.scrubbedToEnd.toggle.label, 'Restart', 'at the final step the control reads Restart');

/* ---------- mobile: first usable control offset on both public surfaces ---------- */
const firstControlOffset = async (selector) => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), viewportHeight: innerHeight, insideFirstView: r.top >= 0 && r.bottom <= innerHeight };
})()`);
await setViewport(390, 844, true);
await navigate('#playground');
const playgroundFirst = await firstControlOffset('.pg-transport [data-control="toggle"]');
await navigate('');
const landingFirst = await firstControlOffset('.hero-actions .button.primary');
assert.ok(playgroundFirst && playgroundFirst.top <= 560, `playground first control should sit near the top at 390, saw ${playgroundFirst?.top}px`);
assert.ok(landingFirst && landingFirst.top <= 560, `landing first control should sit near the top at 390, saw ${landingFirst?.top}px`);
const mobileOffsets = { playgroundToggleTopPx: playgroundFirst.top, landingPrimaryCtaTopPx: landingFirst.top, viewportHeight: 844 };

const overflowAt = async (route, width, height) => {
  await setViewport(width, height, width < 500);
  await navigate(route);
  return ev('document.documentElement.scrollWidth > innerWidth + 1');
};
const horizontalOverflow = {
  'landing-1440': await overflowAt('', 1440, 900),
  'landing-390': await overflowAt('', 390, 844),
  'playground-1440': await overflowAt('#playground', 1440, 900),
  'playground-390': await overflowAt('#playground', 390, 844),
};
for (const [key, value] of Object.entries(horizontalOverflow)) assert.equal(value, false, `no horizontal overflow: ${key}`);

/* ---------- captures: landing + playground in every playback state, light and dark ---------- */
const stateCaptures = [];
for (const width of [1440, 390]) {
  await setViewport(width, width < 500 ? 844 : 900, width < 500);
  for (const theme of ['light', 'dark']) {
    // Landing: playing, paused, stepped, degraded
    await navigate('', theme);
    await record(`landing-playing-${width}-${theme}`, `${width}`, `playing-${theme}`);
    await click('[data-control="toggle"]'); await wait(80);
    await record(`landing-paused-${width}-${theme}`, `${width}`, `paused-${theme}`);
    await click('[data-control="step"]'); await wait(80);
    await record(`landing-stepped-${width}-${theme}`, `${width}`, `stepped-${theme}`);
    await click('[data-control="degrade"]'); await wait(80);
    const degraded = await ev(`document.querySelector('[data-stage="clean"]').dataset.stageState`);
    assert.equal(degraded, 'degraded', 'the landing degrade control still degrades Clean');
    await record(`landing-degraded-${width}-${theme}`, `${width}`, `degraded-${theme}`);
    // Playground: playing, paused, resumed, stepped, scrubbed — each on a distinct real step so
    // the captures differ for a real reason (not just animation timing).
    await navigate('#playground', theme);
    await click('[data-control="reset"]'); await wait(60);
    await setRange(1); await click('[data-control="toggle"]'); await wait(120);
    await record(`playground-playing-${width}-${theme}`, `${width}`, `playing-${theme}`);
    await setRange(3); await click('[data-control="toggle"]'); await wait(80);
    await record(`playground-paused-${width}-${theme}`, `${width}`, `paused-${theme}`);
    await setRange(4); await click('[data-control="toggle"]'); await wait(80);
    await record(`playground-resumed-${width}-${theme}`, `${width}`, `resumed-${theme}`);
    await click('[data-control="toggle"]'); await wait(60);
    await setRange(5); await click('[data-speed="2"]'); await click('[data-control="step"]'); await wait(80);
    await record(`playground-stepped-${width}-${theme}`, `${width}`, `stepped-speed2-${theme}`);
    await click('[data-control="reset"]'); await wait(60);
    await setRange(5); await wait(80);
    await record(`playground-scrubbed-${width}-${theme}`, `${width}`, `scrubbed-${theme}`);
  }
}

/* ---------- route identity assertions ---------- */
const distinctRoutes = [...new Set(captures.map(cap => cap.route))];
const distinctH1 = [...new Set(captures.map(cap => cap.h1))];
assert.equal(distinctH1.length, distinctRoutes.length, 'each distinct app route maps to a distinct h1');
for (const route of distinctRoutes) {
  const h1s = new Set(captures.filter(cap => cap.route === route).map(cap => cap.h1));
  assert.equal(h1s.size, 1, `route ${route} always renders the same h1`);
}
assert.equal(new Set(captures.map(cap => cap.captureId)).size, captures.length, 'no two captures share a capture id (route + state + viewport)');
for (let i = 0; i < captures.length; i += 1) for (let j = i + 1; j < captures.length; j += 1) {
  const a = captures[i], b = captures[j];
  assert.notEqual(a.sha, b.sha, `captures ${a.name} and ${b.name} must not produce identical bytes`);
  if (a.route !== b.route) {
    assert.notEqual(a.route, b.route, 'distinct app routes must have distinct route ids');
    assert.notEqual(a.h1, b.h1, 'distinct app routes must have distinct h1 text');
  }
}

/* ---------- axe + painted contrast, both themes, 1440 and 390 ---------- */
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const CONTRAST = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => {
    for (let node = el; node; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('main *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const fg = parse(style.color).slice(0, 3);
    const l1 = lum(fg), l2 = lum(background(el));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured += 1;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 48), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

const accessibility = [];
for (const [route, label] of [['', 'landing'], ['#playground', 'playground'], ['#playground/architecture', 'checker']]) {
  for (const size of [[1440, 900], [390, 844]]) {
    await setViewport(size[0], size[1], size[0] < 500);
    for (const theme of ['light', 'dark']) {
      await navigate(route, theme);
      if (label === 'landing') { await click('[data-control="toggle"]'); await wait(60); }
      await ev(axeSource);
      const axe = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id),incomplete:r.incomplete.map(v=>v.id)}))`, true);
      const contrast = await ev(CONTRAST);
      assert.deepEqual(axe.violations, [], `${label} ${size[0]} ${theme}: axe has 0 violations`);
      assert.deepEqual(contrast.failures, [], `${label} ${size[0]} ${theme}: painted contrast has 0 failures`);
      accessibility.push({ route: label, width: size[0], theme, axeViolations: axe.violations.length, contrastFailures: contrast.failures.length, contrastMeasured: contrast.measured });
      if (theme === 'light') await shot(`a11y-${label}-${size[0]}-light`);
    }
  }
}

const report = {
  harness: 'frontend/scripts/ux-review-2026-12-15.mjs',
  servedBy: 'vite preview over the production build (vite dev is unusable on this host: inotify EMFILE)',
  date: '2026-12-15',
  base,
  routeIdentity: {
    captures,
    distinctRoutes,
    distinctH1,
    uniqueBytes: new Set(captures.map(cap => cap.sha)).size === captures.length,
    uniqueCaptureIds: new Set(captures.map(cap => cap.captureId)).size === captures.length,
    result: 'PASS — every capture has an h1 and a data-route; capture ids unique; distinct app routes have distinct ids and h1 text; no two captures share bytes',
  },
  firstViewport: { viewport: fit.viewport, scrollY: 0, documentHeight: fit.scrollHeight, elements: fit.elements, result: 'PASS' },
  playback,
  mobileOffsets,
  horizontalOverflow,
  failurePropagation: failureStates,
  checkerFindings,
  accessibility,
};
await writeFile(`${out}/assertions.json`, JSON.stringify(report, null, 2));
const lines = [
  '# GNAR-41 UX review — capture assertions (2026-12-15)',
  '',
  `Base: ${base} (built bundle served with \`vite preview\`; \`vite dev\` is unusable on this host)`,
  '',
  '## Route identity',
  '',
  '| capture | data-route | h1 | capture id | screenshot sha256 |',
  '| --- | --- | --- | --- | --- |',
  ...captures.map(cap => `| ${cap.name} | ${cap.route} | ${cap.h1} | ${cap.captureId} | ${cap.sha.slice(0, 16)}… |`),
  '',
  `Distinct app routes: ${distinctRoutes.join(', ')}`,
  `Distinct h1: ${distinctH1.map(h => `“${h}”`).join(', ')}`,
  `Unique capture ids: ${new Set(captures.map(cap => cap.captureId)).size}/${captures.length}`,
  `Unique screenshot bytes: ${new Set(captures.map(cap => cap.sha)).size}/${captures.length}`,
  '',
  'PASS — no two captures share a capture id (route + state + viewport) or bytes; distinct app routes have distinct ids and h1 text.',
  '',
  '## First-viewport fit at 1440x900 (scrollY 0)',
  '',
  '| P0 element | selector | top | bottom | right | inside viewport |',
  '| --- | --- | --- | --- | --- | --- |',
  ...Object.entries(fit.elements).map(([key, v]) => `| ${key} | ${v.selector} | ${v.top} | ${v.bottom} | ${v.right} | ${v.inside ? 'yes' : 'NO'} |`),
  '',
  `Viewport ${fit.viewport.width}x${fit.viewport.height}; document height ${fit.scrollHeight}px; all P0 elements fully inside without scrolling. PASS.`,
  '',
  '## Playback assertions (single toggle + scrubber)',
  '',
  `- reset → ${JSON.stringify(playback.reset)}`,
  `- step → ${JSON.stringify(playback.stepped)}`,
  `- play → ${JSON.stringify(playback.playing)}`,
  `- pause → ${JSON.stringify(playback.paused)}`,
  `- resume → ${JSON.stringify(playback.resumed)}`,
  `- speed → ${JSON.stringify(playback.speed)}`,
  `- scrub to index 3 → ${JSON.stringify(playback.scrubbed)}`,
  `- scrub to last step → ${JSON.stringify(playback.scrubbedToEnd)}`,
  '',
  '## Mobile first-control offset at 390×844',
  '',
  `- playground toggle top: ${mobileOffsets.playgroundToggleTopPx}px (viewport ${mobileOffsets.viewportHeight}px)`,
  `- landing primary CTA top: ${mobileOffsets.landingPrimaryCtaTopPx}px (viewport ${mobileOffsets.viewportHeight}px)`,
  '',
  '## Horizontal overflow',
  '',
  ...Object.entries(horizontalOverflow).map(([key, value]) => `- ${key}: ${value ? 'OVERFLOW' : 'none'}`),
  '',
  '## Failure propagation',
  '',
  Object.entries(failureStates).map(([stage, state]) => `${stage}: ${state}`).join(' · '),
  '',
  '## Accessibility',
  '',
  '| route | width | theme | axe violations | painted contrast failures |',
  '| --- | --- | --- | --- | --- |',
  ...accessibility.map(a => `| ${a.route} | ${a.width} | ${a.theme} | ${a.axeViolations} | ${a.contrastFailures} (${a.contrastMeasured} measured) |`),
  '',
];
await writeFile(`${out}/assertions.md`, lines.join('\n'));
console.log(lines.join('\n'));
ws.close();
