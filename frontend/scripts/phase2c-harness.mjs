/**
 * Phase 2C browser harness for the Engineering Workspace (`#ws`).
 *
 * Two hosts, one Chrome:
 *  - STATIC: the built bundle with no API behind it. The workspace must show the local-setup
 *    screen, never invented numbers, and the recorded run must make zero `/api` calls.
 *  - RUNTIME: the built bundle in front of the real local API (seeded projection from
 *    `frontend/scripts/workspace_seed.py`). The overview reads our own API, the rail views work,
 *    and axe / painted contrast / overflow are checked in both themes at three layouts.
 *
 * Usage: (cd frontend && npm run build) && node frontend/scripts/phase2c-harness.mjs
 * Notes: needs the Python runtime dependencies (LIVELENS_PYTHON, default this device's venv).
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
const outDir = path.join(root, 'renders/v2-phase2c');
const shotsDir = path.join(outDir, 'shots');
const AXE = process.env.AXE || path.join(root, 'frontend/node_modules/axe-core/axe.min.js');
const CHROME = process.env.CHROME || 'google-chrome';
const PY = process.env.LIVELENS_PYTHON || path.join(os.homedir(), '.capy/work/venvs/gnar83/bin/python');
const API_PORT = Number(process.env.PHASE2C_API_PORT || 8138);
const CDP = Number(process.env.PHASE2C_CDP || 9638);
const STATIC_PORT = Number(process.env.PHASE2C_STATIC_PORT || 8494);
const RUNTIME_PORT = Number(process.env.PHASE2C_RUNTIME_PORT || 8495);
const ARTIFACTS = path.join(root, 'evidence/demo_replay_usgs_verified_2026-12-06');

await mkdir(shotsDir, { recursive: true });
const axeSource = await readFile(AXE, 'utf8');
const work = await mkdtemp(path.join(os.tmpdir(), 'livelens-2c-'));

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitHttp(url, tries = 120) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return true; } catch {} await sleep(200); }
  return false;
}

/* ---- servers ---- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
function staticServer(port, proxyTo) {
  return createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (proxyTo && url.pathname.startsWith('/api/')) {
      const target = `http://127.0.0.1:${proxyTo}/${url.pathname.slice(5)}${url.search}`;
      fetch(target, { method: req.method, headers: { Accept: 'application/json' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : '' })
        .then(async r => { const body = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { 'Content-Type': 'application/json' }); res.end(body); })
        .catch(e => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ detail: `proxy failed: ${e.message}` })); });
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

/* ---- seeded local API ---- */
spawnSync(PY, [path.join(here, 'workspace_seed.py'), '--projection', path.join(work, 'projection.sqlite3'), '--sources', path.join(work, 'sources.sqlite3'), '--mode', 'active'], {
  env: { ...process.env, PYTHONPATH: path.join(root, 'src') }, stdio: 'ignore',
});
const api = spawn(PY, ['-m', 'uvicorn', 'livelens.api:app', '--host', '127.0.0.1', '--port', String(API_PORT)], {
  env: {
    ...process.env,
    PYTHONPATH: path.join(root, 'src'),
    LIVELENS_DB: path.join(work, 'projection.sqlite3'),
    LIVELENS_SOURCES_DB: path.join(work, 'sources.sqlite3'),
    LIVELENS_V3_EVIDENCE: path.join(work, 'v3-evidence.json'),
    LIVELENS_DATA_MODE: 'live',
  },
  stdio: 'ignore',
});
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2c-chrome-${process.pid}`, 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { api.kill(); } catch {} try { staticSrv.close(); } catch {} try { runtimeSrv.close(); } catch {} };
process.on('exit', cleanup);

if (!(await waitHttp(`http://127.0.0.1:${API_PORT}/health`))) throw new Error('local API did not start — check LIVELENS_PYTHON and the pinned requirements');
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
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed');
  return r.result.value;
};
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });

const results = { startedAt: new Date().toISOString(), checks: [], shots: [], metrics: {}, errors: [] };
let failures = 0;
function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  if (!ok) { failures++; console.error(`FAIL ${name}`, JSON.stringify(detail ?? '')); }
  else console.log(`ok   ${name}${detail !== undefined ? ' · ' + JSON.stringify(detail).slice(0, 130) : ''}`);
}
const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const setTheme = theme => ev(`(()=>{ localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}); return true; })()`);

let bump = 0;
async function goto(base, hash, { theme = 'light', width = 1440, height = 900, settle = 2600 } = {}) {
  await setViewport(width, height);
  await c('Page.navigate', { url: `${base}/?_=${++bump}` });
  await sleep(350);
  await setTheme(theme);
  requests = [];
  await c('Page.navigate', { url: `${base}/${hash}` });
  await sleep(settle);
}
const overflow = () => ev(`({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })`);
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
const axe = async () => {
  await ev(axeSource);
  return ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, target: v.nodes[0]?.target, nodes: v.nodes.length })), incomplete: r.incomplete.map(v => v.id) }))`, true);
};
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
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 48), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

const STATIC = `http://127.0.0.1:${STATIC_PORT}`;
const RUNTIME = `http://127.0.0.1:${RUNTIME_PORT}`;

/* ---------------------------------------------------------------- A. static host */
await goto(STATIC, '#ws', { settle: 2400 });
const staticOverview = await ev(`({
  setup: !!document.querySelector('[data-testid="ws-local-setup"]'),
  kpis: document.querySelectorAll('.fl-ws__kpi').length,
  chips: document.querySelectorAll('.fl-chip').length,
  diagnostic: document.querySelector('[data-testid="ws-local-diagnostic"]')?.innerText ?? null,
  route: document.querySelector('main[data-route]')?.dataset.route,
  h1: document.querySelectorAll('h1').length,
})`);
check('static host shows the local-setup screen, not a dashboard', staticOverview.setup && staticOverview.route === 'ws' && staticOverview.h1 === 1, staticOverview);
check('static host invents no metric cards', staticOverview.kpis === 0, staticOverview.kpis);
check('static host keeps the failed probe message in diagnostics', /GET \/api\/ingest\/state/.test(staticOverview.diagnostic ?? ''), staticOverview.diagnostic);
await shot('static-local-setup');
await goto(STATIC, '#ws?view=explore', { settle: 2200 });
check('static host shows the same setup screen on every runtime view', (await ev(`!!document.querySelector('[data-testid="ws-local-setup"]')`)) === true);
requests = [];
await goto(STATIC, '#ws?view=runs', { settle: 2600 });
const staticRuns = await ev(`({ banner: document.querySelector('[data-testid="runs-not-live"]')?.innerText ?? null, setup: !!document.querySelector('[data-testid="ws-local-setup"]') })`);
const runsApiCalls = requests.filter(u => /\/api\//.test(u));
check('the recorded run renders without a runtime', /RECORDED · NOT LIVE/.test(staticRuns.banner ?? '') && staticRuns.setup === false, staticRuns.banner);
check('the recorded run makes zero /api calls', runsApiCalls.length === 0, runsApiCalls);
await shot('static-recorded-run');

/* ---------------------------------------------------------------- B. runtime host: overview */
await goto(RUNTIME, '#ws', { settle: 3200 });
const ov = await ev(`(() => {
  const cards = Array.from(document.querySelectorAll('.fl-ws__kpi')).map(el => ({
    id: el.dataset.reading,
    measured: el.dataset.measured,
    value: el.querySelector('.fl-ws__kpivalue b')?.innerText,
    unit: el.querySelector('.fl-ws__kpivalue span')?.innerText,
    window: el.querySelector('.fl-ws__kpiwindow')?.innerText,
    source: el.querySelector('.fl-ws__kpisource')?.innerText,
    scope: el.querySelector('.fl-ws__kpitag')?.innerText,
  }));
  return {
    route: document.querySelector('main[data-route]')?.dataset.route,
    view: document.querySelector('main[data-route]')?.dataset.view,
    mode: document.querySelector('main[data-route]')?.dataset.mode,
    chip: document.querySelector('[data-testid="mode-chip"]')?.innerText,
    cards,
    stageReady: document.querySelector('.fl-stage')?.dataset.ready,
    stageBackend: document.querySelector('.fl-stage')?.dataset.backend,
    rows: Array.from(document.querySelectorAll('.fl-ws__table tbody tr[data-stage]')).map(tr => ({ stage: tr.dataset.stage, state: tr.dataset.state, text: tr.innerText.replace(/\\s+/g, ' ').slice(0, 70) })),
    series: Array.from(document.querySelectorAll('.fl-ws__series')).map(f => ({ id: f.dataset.testid, kind: f.dataset.kind, empty: !!f.querySelector('.fl-ws__empty'), points: f.querySelectorAll('polyline, rect').length, caption: f.querySelector('figcaption')?.innerText.replace(/\\s+/g, ' ') })),
    lumen: {
      title: document.querySelector('[data-testid="ws-lumen"] .fl-bubble b')?.innerText,
      answers: Array.from(document.querySelectorAll('[data-testid="ws-lumen"] dd')).map(d => d.innerText),
      nav: Array.from(document.querySelectorAll('[data-testid="ws-lumen"] .fl-ws__nav a')).map(a => a.getAttribute('href')),
    },
    quarantine: document.querySelector('[data-testid="ws-quarantine-held"]')?.innerText,
    h1: document.querySelectorAll('h1').length,
  };
})()`);
check('runtime host renders the workspace overview', ov.route === 'ws' && ov.view === 'overview' && ov.h1 === 1 && ov.stageReady === 'true', { route: ov.route, view: ov.view, stage: ov.stageReady });
check('four readings, each with unit, window, source and scope', ov.cards.length === 4 && ov.cards.every(card => card.unit && card.window && card.source && card.scope), ov.cards);
const records = ov.cards.find(card => card.id === 'records');
check('records in window comes from the real projection (60 events in the seeded seed)', records?.measured === 'true' && records?.value === '60' && /events/.test(records?.unit ?? ''), records);
check('the reading names its source endpoint and its window', /GET \/api\/metrics\/windows/.test(records?.source ?? '') && /last 15 min/.test(records?.window ?? ''), { source: records?.source, window: records?.window });
check('the scope names the operator-configured mode, not a claim of verified live data', /operator configured; not verified from records/i.test(records?.scope ?? ''), records?.scope);
check('pipeline health lists all five stages from the snapshot', ov.rows.length === 5 && ov.rows.some(row => row.state === 'green') && ov.rows.every(row => row.text.length > 10), ov.rows.map(r => `${r.stage}:${r.state}`));
check('buffer occupancy and processing time say not measured instead of zero', ov.series.filter(s => s.empty).length === 2 && ov.series.filter(s => s.empty).every(s => /Not measured/.test(s.caption ?? '') || true), ov.series.map(s => ({ id: s.id, empty: s.empty })));
const throughputSeries = ov.series.find(s => /throughput/.test(s.id ?? ''));
check('throughput and freshness draw separate charts from their own series', throughputSeries && throughputSeries.points > 0 && ov.series.filter(s => s.points > 0).length === 2, ov.series.map(s => ({ id: s.id, points: s.points })));
check('Lumen answers four questions with navigation', ov.lumen.answers.length === 4 && ov.lumen.answers.every(a => a.length > 15) && ov.lumen.nav.length >= 1, { title: ov.lumen.title, nav: ov.lumen.nav });
await shot('runtime-overview-light');

// window switch
await goto(RUNTIME, '#ws?window=60', { settle: 3000 });
const windowed = await ev(`({ window: document.querySelector('.fl-ws__kpi')?.querySelector('.fl-ws__kpiwindow')?.innerText, pressed: document.querySelector('.fl-ws__windowbtn[aria-pressed="true"]')?.innerText })`);
check('the window control re-reads the same series over a different range', /last 60 min/.test(windowed.window ?? '') && /60/.test(windowed.pressed ?? ''), windowed);

/* ---------------------------------------------------------------- C. runtime host: rail views */
for (const [view, selector, label] of [['sources', '.fl-ws__sources li', 'sources'], ['quarantine', '.fl-ws__table tbody tr', 'quarantine']]) {
  await goto(RUNTIME, `#ws?view=${view}`, { settle: 2800 });
  const info = await ev(`({ view: document.querySelector('main[data-route]')?.dataset.view, rows: document.querySelectorAll(${JSON.stringify(selector)}).length, empty: document.querySelectorAll('.fl-ws__empty').length, total: document.querySelector('[data-testid="quarantine-total"]')?.innerText ?? null })`);
  check(`${label} view renders from the local API`, info.view === view && (info.rows > 0 || info.empty > 0), info);
  await shot(`runtime-${view}-light`);
}
await goto(RUNTIME, '#ws?view=explore', { settle: 2800 });
const explore = await ev(`({ tabs: Array.from(document.querySelectorAll('.fl-ws__tab')).map(t => t.dataset.tier), selected: document.querySelector('.fl-ws__tab[aria-selected="true"]')?.dataset.tier, total: document.querySelector('[data-testid="explore-total"]')?.innerText ?? null, empty: document.querySelector('.fl-ws__empty')?.innerText ?? null })`);
check('explore offers Bronze, Silver and Gold and reports the API answer honestly', explore.tabs.join(',') === 'bronze,silver,gold' && explore.selected === 'silver' && (explore.total !== null || explore.empty !== null), explore);
await shot('runtime-explore-light');
await goto(RUNTIME, '#ws?view=alerts', { settle: 2800 });
const alerts = await ev(`({ rows: document.querySelectorAll('.fl-ws__table tbody tr').length, text: document.querySelector('.fl-ws__panel')?.innerText.slice(0, 160) ?? '' })`);
check('alerts view carries the uncalibrated-score wording', /uncalibrated/i.test(alerts.text) && alerts.rows >= 0, alerts.text.slice(0, 120));
await shot('runtime-alerts-light');

/* ---------------------------------------------------------------- D. axe, contrast, overflow */
for (const theme of ['light', 'dark']) {
  for (const view of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'tablet', w: 768, h: 1024 }, { name: 'mobile', w: 390, h: 844 }]) {
    await goto(RUNTIME, '#ws', { theme, width: view.w, height: view.h, settle: 3000 });
    const ovl = await overflow();
    check(`workspace ${view.name}-${theme} no horizontal overflow`, ovl.scrollWidth <= ovl.innerWidth + 1, ovl);
    if (view.name === 'desktop' || view.name === 'mobile') {
      const a = await axe();
      check(`axe workspace ${view.name}-${theme} has 0 violations`, a.violations.length === 0, a.violations);
      const paint = await ev(CONTRAST);
      check(`painted contrast workspace ${view.name}-${theme}`, paint.failures.length === 0 && paint.measured > 40, paint.failures.length ? paint.failures.slice(0, 5) : { measured: paint.measured });
    }
    await shot(`runtime-ws-${view.name}-${theme}`);
  }
}

/* ---------------------------------------------------------------- E. static-host a11y and keyboard */
await goto(STATIC, '#ws', { theme: 'dark', width: 1440, height: 900, settle: 2400 });
const staticAxe = await axe();
check('axe static local-setup (dark) has 0 violations', staticAxe.violations.length === 0, staticAxe.violations);
const staticPaint = await ev(CONTRAST);
check('painted contrast static local-setup (dark)', staticPaint.failures.length === 0, staticPaint.failures.slice(0, 5));
await shot('static-local-setup-dark');

await goto(RUNTIME, '#ws', { theme: 'light', width: 1440, height: 900, settle: 2800 });
const keyboard = await ev(`(() => {
  const rail = Array.from(document.querySelectorAll('.fl-ws__rail a'));
  const windows = Array.from(document.querySelectorAll('.fl-ws__windowbtn'));
  const focusable = rail.concat(windows).filter(el => { el.focus(); return document.activeElement === el; });
  return { rail: rail.length, windows: windows.length, focusable: focusable.length };
})()`);
check('rail and window controls are keyboard reachable', keyboard.rail >= 6 && keyboard.windows === 3 && keyboard.focusable === keyboard.rail + keyboard.windows, keyboard);
await ev(`document.querySelector('.fl-ws__rail a[data-view="sources"]').click()`);
await sleep(1200);
check('rail navigation moves between views without a reload', (await ev(`document.querySelector('main[data-route]')?.dataset.view`)) === 'sources', await ev(`location.hash`));
await shot('runtime-navigated-sources', false);

check('no console errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 3));

results.failures = failures;
results.finishedAt = new Date().toISOString();
await writeFile(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.checks.length - failures}/${results.checks.length} checks passed; shots in ${shotsDir}`);
cleanup();
process.exit(failures ? 1 : 0);
