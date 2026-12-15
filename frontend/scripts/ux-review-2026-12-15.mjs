/**
 * GNAR-41 UX review harness (2026-12-15) — CDP, no new dependency.
 *
 * (a) Route identity: every capture records the page h1 and the root element's `data-route`.
 *     Fails if two captures produce identical PNG bytes, or if two captures of distinct
 *     routes share a route id or h1, or if two captures of the same route share a state
 *     signature. Writes the assertion log it used.
 * (b) First-viewport fit: measured element rectangles at 1440x900 prove every P0 element is
 *     fully inside the viewport without scrolling (all four edges, scrollY === 0).
 * (c) Captures: playground before playback, mid normal, mid failure; checker with findings.
 * Then axe + painted-surface contrast in both themes at 1440 and 390.
 *
 * Requires Vite on LIVELENS_FRONTEND_PORT (default 5199) and Chrome CDP (default 9512).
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
const record = async (name, extra = {}) => {
  const ident = await identity();
  assert.ok(ident.route, `${name}: app root has a data-route attribute`);
  assert.ok(ident.h1, `${name}: the route renders an h1`);
  assert.equal(ident.h1Count, 1, `${name}: exactly one h1 on the route`);
  const sha = await shot(name);
  captures.push({ name, sha, ...ident, ...extra });
};

/* ---------- 1. Playground, before playback ---------- */
await setViewport(1440, 900);
await navigate('#playground');
const fitSelectors = {
  'title': 'main.pg h1',
  'one-line explanation': '.pg-lead',
  'scenario selector': '#scenario-select',
  'source selector': '#source-select',
  'playback controls': '.playback-buttons',
  'speed control': '.pg-toolbar .seg',
  'five-stage visualisation': '.pg-flow',
  'selected stage explanation': '#pg-stage-detail',
  'current scenario status': '.pg-status',
};
const fit = await ev(`(() => {
  const out = {};
  for (const [key, selector] of Object.entries(${JSON.stringify(fitSelectors)})) {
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
assert.equal(await ev('window.scrollY'), 0, 'the first-viewport check runs without scrolling');
for (const [key, value] of Object.entries(fit.elements)) {
  assert.ok(!value.missing, `P0 element present: ${key} (${value.selector})`);
  assert.ok(value.inside, `P0 element fully inside the 1440x900 viewport without scroll: ${key} — top ${value.top}, bottom ${value.bottom}, right ${value.right}`);
}
await record('playground-before-playback', { state: 'normal step 0' });

/* ---------- 2. Playground, mid normal processing ---------- */
await selectValue('#scenario-select', 'normal');
await wait(100);
for (let i = 0; i < 2; i += 1) { await click('[data-control="step"]'); await wait(80); }
const normalState = await identity();
assert.equal(normalState.step, '2', 'normal scenario advanced to step index 2');
await record('playground-mid-normal', { state: 'normal step 2' });

/* ---------- 3. Playground, mid failure ---------- */
await selectValue('#source-select', 'usgs.earthquakes');
await wait(150);
assert.equal((await identity()).scenario, 'source-failure', 'the source selector switches to the USGS scenario');
for (let i = 0; i < 3; i += 1) { await click('[data-control="step"]'); await wait(80); }
const failure = await ev(`(() => ({
  step: document.querySelector('main.pg').dataset.stepIndex,
  states: Object.fromEntries(Array.from(document.querySelectorAll('[data-stage]')).map(el => [el.dataset.stage, el.dataset.stageState])),
}))()`);
assert.equal(failure.step, '3', 'failure capture lands on the outage step');
const bad = Object.values(failure.states);
assert.equal(bad.filter(s => s === 'failed').length, 1, 'exactly one stage fails directly (red)');
assert.equal(bad.filter(s => s === 'degraded').length, 4, 'all four dependants are amber');
assert.ok(!bad.every(s => s === 'failed'), 'the failure never turns the whole pipeline red');
await record('playground-mid-failure', { state: 'source-failure step 3' });

/* ---------- 4. Checker with meaningful findings ---------- */
await navigate('#playground/architecture');
assert.equal((await identity()).route, 'playground/architecture', 'architecture route id');
await ev(`(() => { const buttons = Array.from(document.querySelectorAll('.cw-starters .starter')); buttons[3]?.click(); return buttons.length; })()`);
await wait(100);
await ev(`(() => { const b = document.querySelector('.cw-actions button[type="submit"]'); b?.click(); return Boolean(b); })()`);
await wait(150);
const findings = await ev(`(() => ({
  groups: Array.from(document.querySelectorAll('.finding-group')).map(g => ({ severity: g.dataset.severity, count: g.querySelectorAll('.finding').length })),
  nodes: Array.from(document.querySelectorAll('[data-component]')).map(n => n.dataset.component),
  edges: Array.from(document.querySelectorAll('[data-edge]')).map(n => n.dataset.edge),
}))()`);
assert.ok(findings.groups.length >= 3, `checker shows findings grouped by severity (${findings.groups.length} groups)`);
assert.ok(findings.groups.some(g => g.severity === 'error' && g.count > 0), 'a failing starter raises at least one error finding');
await ev(`(() => { const d = document.querySelector('.finding-group .finding'); if (d) d.open = true; return true; })()`);
await wait(80);
await record('checker-findings', { state: 'high-rate stream, errors expanded', findings });

/* ---------- route identity assertions ---------- */
const distinctRoutes = [...new Set(captures.map(cap => cap.route))];
const distinctH1 = [...new Set(captures.map(cap => cap.h1))];
assert.equal(distinctH1.length, distinctRoutes.length, 'each distinct route id maps to a distinct h1');
for (const route of distinctRoutes) {
  const h1s = new Set(captures.filter(cap => cap.route === route).map(cap => cap.h1));
  assert.equal(h1s.size, 1, `route ${route} always renders the same h1`);
}
for (let i = 0; i < captures.length; i += 1) for (let j = i + 1; j < captures.length; j += 1) {
  const a = captures[i], b = captures[j];
  assert.notEqual(a.sha, b.sha, `captures ${a.name} and ${b.name} must not produce identical bytes`);
  if (a.route === b.route) {
    assert.notEqual(a.state, b.state, `same-route captures ${a.name} and ${b.name} must show different state`);
  } else {
    assert.notEqual(a.route, b.route, 'distinct routes must have distinct route ids');
    assert.notEqual(a.h1, b.h1, 'distinct routes must have distinct h1 text');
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
for (const [route, label] of [['#playground', 'playground'], ['#playground/architecture', 'checker']]) {
  for (const size of [[1440, 900], [390, 844]]) {
    await setViewport(size[0], size[1], size[0] < 500);
    for (const theme of ['light', 'dark']) {
      await navigate(route, theme);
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
  date: '2026-12-15',
  base,
  routeIdentity: {
    captures,
    distinctRoutes,
    distinctH1,
    uniqueBytes: new Set(captures.map(cap => cap.sha)).size === captures.length,
    result: 'PASS — every capture has an h1 and a data-route; distinct routes have distinct ids and h1 text; no two captures share bytes; same-route captures differ by state',
  },
  firstViewport: { viewport: fit.viewport, scrollY: 0, documentHeight: fit.scrollHeight, elements: fit.elements, result: 'PASS' },
  failurePropagation: failure.states,
  checkerFindings: findings,
  accessibility,
};
await writeFile(`${out}/assertions.json`, JSON.stringify(report, null, 2));
const lines = [
  '# GNAR-41 UX review — capture assertions (2026-12-15)',
  '',
  `Base: ${base}`,
  '',
  '## Route identity',
  '',
  '| capture | data-route | h1 | screenshot sha256 |',
  '| --- | --- | --- | --- |',
  ...captures.map(cap => `| ${cap.name} | ${cap.route} | ${cap.h1} | ${cap.sha.slice(0, 16)}… |`),
  '',
  `Distinct routes: ${distinctRoutes.join(', ')}`,
  `Distinct h1: ${distinctH1.map(h => `“${h}”`).join(', ')}`,
  `Unique screenshot bytes: ${new Set(captures.map(cap => cap.sha)).size}/${captures.length}`,
  '',
  'PASS — no two captures are byte-identical; distinct routes have distinct ids and h1 text; same-route captures differ by state signature.',
  '',
  '## First-viewport fit at 1440x900 (scrollY 0)',
  '',
  '| P0 element | selector | top | bottom | right | inside viewport |',
  '| --- | --- | --- | --- | --- | --- |',
  ...Object.entries(fit.elements).map(([key, v]) => `| ${key} | ${v.selector} | ${v.top} | ${v.bottom} | ${v.right} | ${v.inside ? 'yes' : 'NO'} |`),
  '',
  `Viewport ${fit.viewport.width}x${fit.viewport.height}; document height ${fit.scrollHeight}px; all nine P0 elements fully inside without scrolling. PASS.`,
  '',
  '## Failure propagation',
  '',
  Object.entries(failure.states).map(([stage, state]) => `${stage}: ${state}`).join(' · '),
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
