/**
 * Workspace hierarchy harness: proves route identity, first-viewport priority, the
 * Advanced rail group and its keyboard order, and captures populated/empty states in
 * both themes at 1440 and 390.
 *
 * Route identity rules (the bug this harness exists to catch): every capture must
 * report the expected `data-route` on the app root and one unique non-empty <h1>.
 * The harness FAILS if two screenshots are byte-identical or two captures share a
 * route id — an unknown hash silently rendering the landing page is a failure, not a pass.
 *
 * Run against a live stack: scripts/run-hierarchy-harness.sh
 */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5257'}`;
const cdpPort = process.env.CDP_PORT || '9357';
const out = process.env.SCREENSHOT_DIR || '/tmp/hierarchy';
await mkdir(out, { recursive: true });
await mkdir(`${out}/pack`, { recursive: true });

const python = process.env.LIVELENS_PYTHON || 'python3';
const seedScript = new URL('./workspace_seed.py', import.meta.url).pathname;
const seed = mode => {
  const run = spawnSync(python, [seedScript, '--projection', process.env.LIVELENS_DB, '--sources', process.env.LIVELENS_SOURCES_DB, '--mode', mode], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`seed ${mode} failed: ${run.stderr || run.stdout}`);
};

const tabs = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const OVERFLOW = `(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }))()`;
const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => {
    for (let node = el; node; node = node.parentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      const parts = parse(bg);
      if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    let fg = parse(style.color).slice(0, 3); let fgSource = 'color';
    if (el.ownerSVGElement) { const fill = style.fill; if (fill && fill !== 'none') { fg = parse(fill).slice(0, 3); fgSource = 'fill'; } }
    let bg = background(el);
    if (el.ownerSVGElement) { for (let h = el.parentElement; h; h = h.parentElement) { const s = getComputedStyle(h).backgroundColor; const p = parse(s); if (p.length >= 3 && (p[3] === undefined || p[3] > 0.95)) { bg = p.slice(0, 3); break; } } }
    if (fgSource === 'fill') { const alpha = (parse(style.fill)[3] ?? 1) * (Number(style.fillOpacity ?? 1)); if (alpha < 1) fg = fg.map((v, i) => v * alpha + bg[i] * (1 - alpha)); }
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

async function open(hash, theme = 'light', width = 1440, height = width < 500 ? 844 : 900) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${ui}/?h=${Date.now()}${hash}` });
  await wait(500);
  await ev(`(()=>{try{localStorage.setItem('livelens.theme',${JSON.stringify(theme)});}catch(e){} document.documentElement.dataset.theme=${JSON.stringify(theme)};return true;})()`);
  await wait(1500);
  if ((await ev(`document.body.innerText`)).includes('DATA MODE · unavailable')) {
    await c('Page.navigate', { url: `${ui}/?h=${Date.now()}b${hash}` });
    await wait(400);
    await ev(`(()=>{try{localStorage.setItem('livelens.theme',${JSON.stringify(theme)});}catch(e){} document.documentElement.dataset.theme=${JSON.stringify(theme)};return true;})()`);
    await wait(1500);
  }
  if (hash.startsWith('#home')) {
    // The projection is fetched asynchronously; on a loaded CI runner 1500ms can elapse
    // before Home has painted. Poll (bounded) for the priority items or an error state
    // instead of probing a blank tree — this waits, it does not relax any assertion.
    const ready = `(async () => {
      const t0 = Date.now();
      while (Date.now() - t0 < 6000) {
        if (document.querySelector('[data-priority]')) return true;
        if (/API REQUEST FAILED|DATA MODE · unavailable/i.test(document.body.innerText || '')) return false;
        await new Promise(r => setTimeout(r, 100));
      }
      return false;
    })()`;
    await ev(ready, true);
  }
}

const sha = buf => createHash('sha256').update(buf).digest('hex');

async function capture(label) {
  const png = await c('Page.captureScreenshot', { format: 'png' });
  const buf = Buffer.from(png.data, 'base64');
  await writeFile(`${out}/${label}.png`, buf);
  return sha(buf);
}

/** One screen's identity: expected data-route, exactly one non-empty h1. */
async function identity(expectedRoute) {
  const route = await ev(`document.getElementById('root')?.dataset.route ?? null`);
  const guard = await ev(`document.documentElement.dataset.route ?? null`);
  const headings = await ev(`Array.from(document.querySelectorAll('h1')).map(h => h.textContent.trim()).filter(Boolean)`);
  assert.equal(route, expectedRoute, `app root data-route ${JSON.stringify(route)} != ${JSON.stringify(expectedRoute)}`);
  assert.equal(guard, expectedRoute, `document data-route ${JSON.stringify(guard)} != ${JSON.stringify(expectedRoute)}`);
  assert.equal(headings.length, 1, `${expectedRoute}: expected exactly one h1, got ${JSON.stringify(headings)}`);
  return { route, heading: headings[0] };
}

const ROUTES = [
  { name: 'landing', hash: '', route: 'landing' },
  { name: 'playground', hash: '#playground', route: 'playground' },
  { name: 'overview', hash: '#home', route: 'home' },
  { name: 'activity', hash: '#overview', route: 'overview' },
  { name: 'data-journey', hash: '#pipeline', route: 'pipeline' },
  { name: 'explore-data', hash: '#explore', route: 'explore' },
  { name: 'sources', hash: '#sources', route: 'sources' },
  { name: 'alerts', hash: '#alerts', route: 'alerts' },
  { name: 'recorded-runs', hash: '#replay', route: 'replay' },
  { name: 'quarantine', hash: '#quarantine', route: 'quarantine' },
  { name: 'data-quality', hash: '#quality', route: 'quality' },
  { name: 'consumer-recovery', hash: '#consumers', route: 'consumers' },
  { name: 'source-detail', hash: '#source?id=wikimedia-harness', route: 'source' },
];

/* ---------- 1. populated pack: identity, uniqueness, axe, contrast, overflow ---------- */
seed('active');
const pack = [];
for (const route of ROUTES) {
  await open(route.hash, 'light', 1440);
  const idn = await identity(route.route);
  const digest = await capture(`pack/${route.name}-light-1440`);
  const contrast = await ev(CONTRAST_PROBE);
  assert.deepEqual(contrast.failures, [], `${route.name}: painted contrast ${JSON.stringify(contrast.failures.slice(0, 4))}`);
  await ev(axeSource);
  const violations = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
  assert.deepEqual(violations, [], `${route.name}: axe ${JSON.stringify(violations)}`);
  pack.push({ name: route.name, route: idn.route, heading: idn.heading, digest });
}

// Byte-identical and shared-route failures.
const byDigest = new Map();
for (const item of pack) {
  assert.ok(!byDigest.has(item.digest), `capture for ${item.name} is byte-identical to ${byDigest.get(item.digest)} (route ${item.route})`);
  byDigest.set(item.digest, item.name);
}
const byRoute = new Map();
for (const item of pack) {
  assert.ok(!byRoute.has(item.route), `captures ${item.name} and ${byRoute.get(item.route)} share route id ${item.route}`);
  byRoute.set(item.route, item.name);
}
const headings = new Set(pack.map(p => p.heading));
assert.equal(headings.size, pack.length, `two screens share the same h1: ${JSON.stringify(pack.map(p => p.heading))}`);

for (const route of ROUTES) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      if (theme === 'light' && width === 1440) continue;
      await open(route.hash, theme, width);
      await identity(route.route);
      const overflow = await ev(OVERFLOW);
      assert.ok(overflow.scroll <= overflow.inner + 1, `${route.name} ${theme} ${width}: horizontal overflow ${overflow.scroll} > ${overflow.inner}`);
      const contrast = await ev(CONTRAST_PROBE);
      assert.deepEqual(contrast.failures, [], `${route.name} ${theme} ${width}: painted contrast ${JSON.stringify(contrast.failures.slice(0, 4))}`);
      await capture(`pack/${route.name}-${theme}-${width}`);
    }
  }
}

/* ---------- 2. first viewport at 1440x900: three priority items inside the fold ---------- */
await open('#home', 'light', 1440, 900);
const viewport = await ev(`(() => {
  const seen = Array.from(document.querySelectorAll('[data-priority]')).map(el => {
    const r = el.getBoundingClientRect();
    return { key: el.dataset.priority, top: Math.round(r.top), bottom: Math.round(r.bottom), height: Math.round(r.height) };
  });
  return { height: window.innerHeight, seen };
})()`);
assert.equal(viewport.height, 900, 'viewport is not 1440x900');
for (const key of ['now', 'attention', 'action']) {
  const item = viewport.seen.find(s => s.key === key);
  assert.ok(item, `missing priority item ${key}`);
  assert.ok(item.top >= 0 && item.bottom <= 900, `${key} is outside the first viewport: ${JSON.stringify(item)}`);
}
const order = ['now', 'attention', 'action'].map(k => viewport.seen.find(s => s.key === k).top);
assert.deepEqual(order, [...order].sort((a, b) => a - b), 'priority items are not in now → attention → action order');
assert.ok(await ev(`Boolean(document.querySelector('[data-priority="action"] [data-testid="overview-primary"]'))`), 'next action has no primary control');
assert.ok(await ev(`Boolean(document.querySelector('[data-priority="now"] [data-testid="overview-last-interval"]'))`), 'now has no records-in-last-interval value');

/* ---------- 3. empty state: the same three items, honest not zeros ---------- */
seed('idle');
await open('#home', 'light', 1440, 900);
await ev(`localStorage.removeItem('livelens.rail.advanced')`);
const empty = await ev(`(() => {
  const now = document.querySelector('[data-testid="overview-last-interval"]')?.textContent?.trim() ?? null;
  const attention = document.querySelector('[data-testid="attention-none"]')?.textContent?.trim() ?? null;
  const action = document.querySelector('[data-testid="overview-primary"]')?.textContent?.trim() ?? null;
  const variant = document.querySelector('.home')?.dataset.variant ?? null;
  return { now, attention, action, variant };
})()`);
assert.equal(empty.variant, 'idle', `empty home variant is ${empty.variant}`);
assert.equal(empty.now, 'Not measured', `empty now shows ${empty.now}, expected "Not measured" rather than a zero`);
assert.ok(empty.attention && /nothing to watch|No source/i.test(empty.attention), 'empty attention is not honest');
assert.ok(empty.action, 'empty state has no primary action');
for (const theme of ['light', 'dark']) for (const width of [1440, 390]) {
  await open('#home', theme, width);
  await identity('home');
  await capture(`pack/overview-empty-${theme}-${width}`);
}
seed('active');

/* ---------- 4. keyboard order through the rail with Advanced collapsed ---------- */
await open('#home', 'light', 1440);
await ev(`localStorage.removeItem('livelens.rail.advanced'); location.hash = '#home'; location.reload()`);
await wait(1600);
const collapsed = await ev(`(() => {
  const toggle = document.querySelector('.rail-advanced-toggle');
  const group = document.getElementById('rail-advanced');
  return { expanded: toggle?.getAttribute('aria-expanded'), hidden: group?.hidden ?? null, items: group ? group.querySelectorAll('button').length : 0 };
})()`);
assert.equal(collapsed.expanded, 'false', 'Advanced is not collapsed by default');
assert.equal(collapsed.hidden, true, 'Advanced group is not hidden while collapsed');

// Tab from the top; record the rail order. Advanced's items must not appear while collapsed.
await ev(`document.querySelector('.skip').focus()`);
const railOrder = [];
let sawAdvanced = false;
for (let i = 0; i < 20; i++) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const state = await ev(`(() => { const el = document.activeElement; if (!el || !el.closest('.rail')) return null; const group = el.closest('#rail-advanced'); return { label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40), advanced: Boolean(group) }; })()`);
  if (!state) continue;
  if (state.label.startsWith('Advanced')) { sawAdvanced = true; break; }
  if (!railOrder.includes(state.label)) railOrder.push(state.label);
}
assert.ok(sawAdvanced, 'keyboard never reached the Advanced toggle');
assert.ok(railOrder.includes('Overview') && railOrder.includes('Sources') && railOrder.includes('Data Journey'), `rail keyboard order missing primary items: ${JSON.stringify(railOrder)}`);
const primaryLabels = ['Overview', 'Sources', 'Data Journey', 'Explore Data', 'Alerts', 'Recorded Runs'];
const filtered = railOrder.filter(l => primaryLabels.includes(l));
assert.deepEqual(filtered, primaryLabels, `rail keyboard order is ${JSON.stringify(filtered)}`);
assert.ok(!railOrder.some(l => ['Quarantine', 'Data quality', 'Consumer & recovery'].includes(l)), 'collapsed Advanced items were keyboard reachable');

// Expand Advanced and confirm its items are now reachable, then persistence.
await ev(`document.querySelector('.rail-advanced-toggle').click()`);
await wait(200);
const expanded = await ev(`(() => { const g=document.getElementById('rail-advanced'); return { hidden:g.hidden, stored: localStorage.getItem('livelens.rail.advanced') }; })()`);
assert.equal(expanded.hidden, false, 'Advanced did not expand');
assert.equal(expanded.stored, 'open', 'Advanced state was not remembered');
await open('#home', 'light', 1440);
const remembered = await ev(`document.querySelector('.rail-advanced-toggle').getAttribute('aria-expanded')`);
assert.equal(remembered, 'true', 'Advanced did not remember its open state after navigation');

await writeFile(`${out}/hierarchy-transcript.json`, JSON.stringify({ pack, viewport, empty, railOrder, keyboard: { sawAdvanced, filtered }, advanced: { collapsed, expanded, remembered } }, null, 1));
console.log(JSON.stringify({ result: 'pass', captures: pack.length, viewport: viewport.seen, railOrder, empty }, null, 1));
ws.close();
