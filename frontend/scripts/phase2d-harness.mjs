/**
 * Phase 2D end-to-end harness for the integrated V2 build.
 *
 * Walks every route the product exposes after the integration (V2 surfaces, the remaining V1
 * screens and the folded V1 hashes) in both themes at three breakpoints, on a static host and
 * in front of the local API; checks route identity, one h1, overflow, axe and painted contrast
 * on the V2 surfaces, keyboard reach on the usable links, reduced motion, the static-host
 * honesty of the workspace and the recorded run's zero `/api` calls.
 *
 * Usage: (cd frontend && npm run build) && node frontend/scripts/phase2d-harness.mjs
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outDir = path.join(root, 'renders/v2-phase2d');
const shotsDir = path.join(outDir, 'shots');
const AXE = process.env.AXE || path.join(root, 'frontend/node_modules/axe-core/axe.min.js');
const CHROME = process.env.CHROME || 'google-chrome';
const PY = process.env.LIVELENS_PYTHON || path.join(os.homedir(), '.capy/work/venvs/gnar83/bin/python');
const API_PORT = Number(process.env.PHASE2D_API_PORT || 8139);
const CDP = Number(process.env.PHASE2D_CDP || 9640);
const STATIC_PORT = Number(process.env.PHASE2D_STATIC_PORT || 8501);
const RUNTIME_PORT = Number(process.env.PHASE2D_RUNTIME_PORT || 8502);
const ARTIFACTS = path.join(root, 'evidence/demo_replay_usgs_verified_2026-12-06');

await mkdir(shotsDir, { recursive: true });
const axeSource = await readFile(AXE, 'utf8');
const work = await mkdtemp(path.join(os.tmpdir(), 'livelens-2d-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitHttp(url, tries = 120) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return true; } catch {} await sleep(200); } return false; }

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
function staticServer(port, proxyTo) {
  return createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (proxyTo && url.pathname.startsWith('/api/')) {
      fetch(`http://127.0.0.1:${proxyTo}/${url.pathname.slice(5)}${url.search}`, { method: req.method, headers: { Accept: 'application/json' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : '' })
        .then(async r => { const body = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { 'Content-Type': 'application/json' }); res.end(body); })
        .catch(e => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ detail: String(e) })); });
      return;
    }
    if (['/demo.json', '/manifest.json', '/pipeline_run.json'].includes(url.pathname)) {
      const file = path.join(ARTIFACTS, url.pathname.slice(1));
      if (existsSync(file)) { res.writeHead(200, { 'Content-Type': 'application/json' }); createReadStream(file).pipe(res); return; }
      res.writeHead(404); res.end('not found'); return;
    }
    const rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(dist, decodeURIComponent(rel));
    if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1');
}
const staticSrv = staticServer(STATIC_PORT, null);
const runtimeSrv = staticServer(RUNTIME_PORT, API_PORT);
spawnSync(PY, [path.join(here, 'workspace_seed.py'), '--projection', path.join(work, 'projection.sqlite3'), '--sources', path.join(work, 'sources.sqlite3'), '--mode', 'active'], { env: { ...process.env, PYTHONPATH: path.join(root, 'src') }, stdio: 'ignore' });
const api = spawn(PY, ['-m', 'uvicorn', 'livelens.api:app', '--host', '127.0.0.1', '--port', String(API_PORT)], {
  env: { ...process.env, PYTHONPATH: path.join(root, 'src'), LIVELENS_DB: path.join(work, 'projection.sqlite3'), LIVELENS_SOURCES_DB: path.join(work, 'sources.sqlite3'), LIVELENS_V3_EVIDENCE: path.join(work, 'v3-evidence.json'), LIVELENS_DATA_MODE: 'live' }, stdio: 'ignore',
});
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2d-chrome-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { api.kill(); } catch {} try { staticSrv.close(); } catch {} try { runtimeSrv.close(); } catch {} };
process.on('exit', cleanup);
if (!(await waitHttp(`http://127.0.0.1:${API_PORT}/health`))) throw new Error('local API did not start');
if (!(await waitHttp(`http://127.0.0.1:${CDP}/json`))) throw new Error('chrome did not expose CDP');

const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const consoleErrors = []; let requests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map(a => a.value || a.description).join(' '));
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed'); return r.result.value; };
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });

const results = { startedAt: new Date().toISOString(), checks: [], shots: [], metrics: {} };
let failures = 0;
function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  if (!ok) { failures++; console.error(`FAIL ${name}`, JSON.stringify(detail ?? '').slice(0, 220)); }
  else console.log(`ok   ${name}${detail !== undefined ? ' · ' + JSON.stringify(detail).slice(0, 120) : ''}`);
}
let bump = 0;
const BASE = `http://127.0.0.1:${STATIC_PORT}`;
const RUNTIME = `http://127.0.0.1:${RUNTIME_PORT}`;
async function goto(base, hash, { theme = 'light', width = 1440, height = 900, settle = 2200 } = {}) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${base}/?_=${++bump}` });
  await sleep(300);
  await ev(`localStorage.setItem('livelens.theme', ${JSON.stringify(theme)})`);
  requests = [];
  await c('Page.navigate', { url: `${base}/${hash}` });
  await sleep(settle);
}
const shot = async (name, fullPage = true) => {
  let params = { format: 'png' };
  if (fullPage) {
    const metrics = await c('Page.getLayoutMetrics');
    const h = Math.ceil(metrics.cssContentSize.height);
    params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: await ev('window.innerWidth'), height: Math.min(h, 4200), scale: 1 } };
  }
  const { data } = await c('Page.captureScreenshot', params);
  await writeFile(path.join(shotsDir, name + '.png'), Buffer.from(data, 'base64'));
  results.shots.push(name + '.png');
};
const axe = async () => { await ev(axeSource); return ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => r.violations.map(v => v.id + ' @ ' + v.nodes.map(n => n.target.join(' ')).slice(0, 2).join(' | ')))`, true); };
const CONTRAST = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => { for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3); } return [255, 255, 255]; };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('.fl-page *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text || ['STYLE','SCRIPT','NOSCRIPT'].includes(el.tagName)) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const l1 = lum(parse(style.color).slice(0, 3)); const l2 = lum(background(el));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: +ratio.toFixed(2) });
  }
  return { failures, measured };
})()`;

/* ---------------------------------------------------------------- A. V2 routes, both themes, three breakpoints */
const V2_ROUTES = [
  { name: 'landing', hash: '', route: 'landing' },
  { name: 'lab', hash: '#lab', route: 'lab' },
  { name: 'onboarding', hash: '#onboarding', route: 'onboarding' },
  { name: 'workspace', hash: '#ws', route: 'ws' },
  { name: 'architecture', hash: '#architecture', route: 'architecture' },
];
let axeRuns = 0;
for (const theme of ['light', 'dark']) {
  for (const vp of [{ n: 'desktop', w: 1440, h: 900 }, { n: 'tablet', w: 768, h: 1024 }, { n: 'mobile', w: 390, h: 844 }]) {
    for (const route of V2_ROUTES) {
      await goto(BASE, route.hash, { theme, width: vp.w, height: vp.h, settle: 2600 });
      const state = await ev(`({ route: document.querySelector('main[data-route]')?.dataset.route, h1: document.querySelectorAll('h1').length, scroll: document.documentElement.scrollWidth, inner: window.innerWidth, theme: document.documentElement.dataset.theme })`);
      check(`${route.name} ${vp.n}-${theme} identity`, state.route === route.route && state.h1 === 1 && state.theme === theme, state);
      check(`${route.name} ${vp.n}-${theme} no overflow`, state.scroll <= state.inner + 1, { scroll: state.scroll, inner: state.inner });
      if (vp.n !== 'tablet') await shot(`${route.name}-${vp.n}-${theme}`);
      if (vp.n === 'desktop' || vp.n === 'mobile') {
        if (axeRuns < 8 || (vp.n === 'desktop' && theme === 'light') || route.name === 'architecture') {
          const a = await axe();
          check(`${route.name} ${vp.n}-${theme} axe 0`, a.length === 0, a);
          const paint = await ev(CONTRAST);
          check(`${route.name} ${vp.n}-${theme} painted contrast 0`, paint.failures.length === 0, paint.failures.slice(0, 4));
          axeRuns += 1;
        }
      }
    }
  }
}

/* ---------------------------------------------------------------- B. folded V1 hashes and remaining V1 screens */
const FOLDED = [
  { hash: '#home', route: 'ws', view: 'overview' },
  { hash: '#overview', route: 'ws', view: 'overview' },
  { hash: '#quarantine', route: 'ws', view: 'quarantine' },
  { hash: '#alerts', route: 'ws', view: 'alerts' },
];
for (const item of FOLDED) {
  await goto(BASE, item.hash, { settle: 2000 });
  const state = await ev(`({ route: document.querySelector('main[data-route]')?.dataset.route, view: document.querySelector('main[data-route]')?.dataset.view, hash: location.hash })`);
  check(`folded ${item.hash} lands on the V2 workspace (${item.view})`, state.route === item.route && state.view === item.view && state.hash.startsWith('#ws'), state);
}
const V1_SCREENS = [
  { hash: '#playground/architecture', route: 'playground', name: 'architecture' },
  { hash: '#replay', route: 'replay', name: 'replay' },
  { hash: '#quality', route: 'quality', name: 'quality' },
  { hash: '#consumers', route: 'consumers', name: 'consumers' },
  { hash: '#playground', route: 'playground', name: 'playground' },
];
for (const item of V1_SCREENS) {
  await goto(BASE, item.hash, { settle: 2200 });
  const state = await ev(`({ route: document.documentElement.dataset.route ?? document.querySelector('main[data-route]')?.dataset.route, hash: location.hash, h1: document.querySelectorAll('h1').length, text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 60) })`);
  check(`V1 screen ${item.name} still resolves`, state.hash.includes(item.hash.slice(1).split('?')[0]) && state.h1 >= 1 && state.text.length > 10, state);
  await shot(`v1-${item.name}-light`);
}

/* ---------------------------------------------------------------- C. runtime host: the integrated workspace */
await goto(RUNTIME, '#ws', { settle: 3000 });
const runtime = await ev(`({
  setup: !!document.querySelector('[data-testid="ws-local-setup"]'),
  cards: Array.from(document.querySelectorAll('.fl-ws__kpi')).map(card => card.dataset.reading + '=' + card.querySelector('b')?.innerText),
  rows: document.querySelectorAll('.fl-ws__table tbody tr[data-stage]').length,
})`);
check('runtime host renders the workspace readings from the real API', runtime.setup === false && runtime.cards.length === 4 && runtime.cards[0] === 'records=60' && runtime.rows === 5, runtime);
await goto(RUNTIME, '#home', { settle: 2800 });
check('the folded V1 #home reads the same V2 workspace', (await ev(`document.querySelector('main[data-route]')?.dataset.view`)) === 'overview');
await goto(RUNTIME, '#ws?view=quarantine', { settle: 2600 });
const quarantine = await ev(`document.querySelector('[data-testid="quarantine-total"]')?.innerText ?? null`);
check('quarantine view reads the API through the folded route', /held/.test(quarantine ?? ''), quarantine);

/* ---------------------------------------------------------------- D. failure and recovery */
await goto(BASE, '#ws', { settle: 2200 });
const offline = await ev(`({ setup: !!document.querySelector('[data-testid="ws-local-setup"]'), cards: document.querySelectorAll('.fl-ws__kpi').length, diagnostic: document.querySelector('[data-testid="ws-local-diagnostic"]')?.innerText ?? '' })`);
check('offline API: the workspace shows the local-setup screen with no readings', offline.setup && offline.cards === 0 && /GET \/api\/ingest\/state/.test(offline.diagnostic), offline);
requests = [];
await goto(BASE, '#ws?view=runs', { settle: 2400 });
check('recorded run on the static host makes zero /api calls', requests.filter(u => /\/api\//.test(u)).length === 0 && (await ev(`!!document.querySelector('[data-testid="runs-not-live"]')`)) === true);
await goto(BASE, '#lab?nogl=1', { settle: 2600 });
const fallback = await ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason, ready: document.querySelector('.fl-stage')?.dataset.ready })`);
check('deliberate no-WebGL path still renders the lab', fallback.backend === 'canvas2d' && ['no-webgl', 'software-rendering'].includes(fallback.reason) && fallback.ready === 'true', fallback);

/* ---------------------------------------------------------------- E. reduced motion + keyboard */
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await goto(BASE, '#lab', { settle: 2400 });
const still1 = await ev(`document.querySelector('.fl-stage canvas')?.toDataURL?.().length ?? 0`);
await sleep(700);
const still2 = await ev(`document.querySelector('.fl-stage canvas')?.toDataURL?.().length ?? 0`);
check('reduced motion holds the lab scene still', still1 > 1000 && still2 > 1000 && still1 === still2, { still1, still2 });
await c('Emulation.setEmulatedMedia', { features: [] });
await goto(BASE, '', { settle: 2400 });
const keyboard = await ev(`(() => {
  const links = Array.from(document.querySelectorAll('.fl-top a, .fl-cta .fl-btn')).filter(el => el.offsetParent !== null);
  const ok = links.filter(el => { el.focus(); return document.activeElement === el; });
  return { total: links.length, focusable: ok.length, labels: links.map(el => (el.innerText || el.getAttribute('aria-label') || '').trim()).filter(Boolean).length };
})()`);
check('every landing nav and CTA control is focusable and named', keyboard.total >= 6 && keyboard.focusable === keyboard.total && keyboard.labels === keyboard.total, keyboard);
const headingOrder = await ev(`Array.from(document.querySelectorAll('h1, h2')).slice(0, 6).map(h => h.tagName).join(',')`);
check('one h1 and headings descending on the landing', /^H1(,H2)*$/.test(headingOrder), headingOrder);
check('no console errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 3));

results.failures = failures;
results.finishedAt = new Date().toISOString();
await writeFile(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.checks.length - failures}/${results.checks.length} checks passed; shots in ${shotsDir}`);
cleanup();
process.exit(failures ? 1 : 0);
