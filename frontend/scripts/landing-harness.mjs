/**
 * Landing harness — Flume landing at `/` (V2).
 *
 * Replaces the V1 landing harness that asserted the retired V1 landing DOM. Same purpose:
 * route identity, one h1, hero controls, CTA navigation, overflow, axe, light/dark distinction
 * and screenshots — against the Flume landing that `scripts/phase2a-harness.mjs` guards in depth.
 * The Flume hero is driven by the deterministic playground engine; every value is labelled
 * simulated and the landing makes no `/api` request.
 *
 * Run against a built bundle: frontend/scripts/run-landing-harness.sh
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdpPort = process.env.CHROME_DEVTOOLS || '9511';
const out = process.env.SCREENSHOT_DIR || '/tmp/landing';
await mkdir(out, { recursive: true });

const tabs = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const errors = []; let requests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });

const failures = [];
function check(ok, name, detail) {
  if (!ok) { failures.push(name); console.error('FAIL', name, JSON.stringify(detail ?? '').slice(0, 220)); }
  else console.log('ok  ', name);
}
async function open(theme, width, height, hash = '') {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${ui}/?_=${Date.now()}` });
  await wait(300);
  await ev(`localStorage.setItem('livelens.theme', ${JSON.stringify(theme)})`);
  requests = [];
  await c('Page.navigate', { url: `${ui}/${hash}` });
  await wait(2600);
}

let light = null; let dark = null;
for (const theme of ['light', 'dark']) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await open(theme, width, height);
    const state = await ev(`({
      route: document.querySelector('main[data-route]')?.dataset.route,
      h1: document.querySelectorAll('h1').length,
      h1Text: document.querySelector('h1')?.innerText ?? '',
      scenario: document.querySelector('main[data-route]')?.dataset.scenario,
      chips: document.querySelectorAll('.fl-scenario').length,
      stageReady: document.querySelector('.fl-stage')?.dataset.ready,
      pebble: document.querySelector('.fl-pebble')?.dataset.pebble ?? null,
      simChip: !!document.querySelector('[data-testid="simulated-chip"]'),
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      theme: document.documentElement.dataset.theme,
    })`);
    const png = (await c('Page.captureScreenshot', { format: 'png' })).data;
    await writeFile(`${out}/landing-${theme}-${width}.png`, Buffer.from(png, 'base64'));
    const digest = createHash('sha1').update(png).digest('hex');
    if (theme === 'light' && width === 1440) light = digest;
    if (theme === 'dark' && width === 1440) dark = digest;
    check(state.route === 'landing' && state.h1 === 1 && /See the line/.test(state.h1Text), `identity ${theme} ${width}`, state);
    check(state.chips === 4 && state.stageReady === 'true' && state.simChip, `hero controls ready ${theme} ${width}`, state);
    check(state.scroll <= state.inner + 1, `no overflow ${theme} ${width}`, { scroll: state.scroll, inner: state.inner });
    check(!requests.some(u => /\/api\//.test(u)), `no /api request ${theme} ${width}`);
    if (theme === 'light' && width === 1440) {
      const axe = await ev(axeSource + `; axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => r.violations.map(v => v.id))`, true);
      check(axe.length === 0, 'axe landing light 1440', axe);
    }
  }
}
check(light !== dark, 'light and dark landings are visually distinct captures');

// scenario switching drives the engine + Pebble
await open('light', 1440, 900);
const before = await ev(`({ scenario: document.querySelector('main[data-route]')?.dataset.scenario, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, labels: Array.from(document.querySelectorAll('.fl-label')).map(l => l.dataset.stageState).join(',') })`);
await ev(`document.querySelector('.fl-scenario[data-scenario="source-failure"]').click()`);
await wait(600);
const after = await ev(`({ scenario: document.querySelector('main[data-route]')?.dataset.scenario, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, labels: Array.from(document.querySelectorAll('.fl-label')).map(l => l.dataset.stageState).join(','), bubble: document.querySelector('.fl-bubble')?.innerText ?? '' })`);
check(before.scenario !== after.scenario && after.scenario === 'source-failure' && after.pebble === 'failure' && /failed/i.test(after.bubble), 'scenario switching drives Pebble and the stage states', { before, after: { scenario: after.scenario, pebble: after.pebble } });

// CTA navigation into the workspace and back
await ev(`Array.from(document.querySelectorAll('.fl-cta .fl-btn')).find(b => /Open the workspace/.test(b.innerText)).click()`);
await wait(1800);
const routed = await ev(`({ hash: location.hash, route: document.querySelector('main[data-route]')?.dataset.route, setup: !!document.querySelector('[data-testid="ws-local-setup"]') })`);
check(routed.route === 'ws' && routed.hash.startsWith('#ws'), 'the primary CTA opens the V2 workspace', routed);
await ev(`history.back()`);
await wait(1200);
check((await ev(`document.querySelector('main[data-route]')?.dataset.route`)) === 'landing', 'browser back returns to the landing');

// the folded V1 workspace hash lands on the V2 workspace
await c('Page.navigate', { url: `${ui}/#home` });
await wait(2000);
const folded = await ev(`({ route: document.querySelector('main[data-route]')?.dataset.route, hash: location.hash })`);
check(folded.route === 'ws' && folded.hash.startsWith('#ws'), 'V1 #home folds onto the V2 workspace', folded);

check(errors.length === 0, 'no console errors', errors.slice(0, 3));
console.log(JSON.stringify({ result: failures.length ? 'fail' : 'pass', captures: 4, failures }, null, 1));
process.exit(failures.length ? 1 : 0);
