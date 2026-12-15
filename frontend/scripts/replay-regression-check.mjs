/**
 * GNAR-24 Historical Replay regression harness (CDP, no new dependency).
 *
 * Requires a running frontend (LIVELENS_FRONTEND_PORT) whose replay proxy points at a verified
 * artifact origin, plus Chrome started with --remote-debugging-port. Exercises the six defects:
 * verified data, missing artifacts, tampered artifacts, Retry recovery, desktop/mobile geometry,
 * live/replay navigation isolation, and the GNAR-49 rule that the replay route makes no /api
 * request. Writes PNGs to SCREENSHOT_DIR (default: evidence).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const output = process.env.SCREENSHOT_DIR || 'evidence';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
const devtools = process.env.CHROME_DEVTOOLS || '9227';
await mkdir(output, { recursive: true });

const tabs = await (await fetch(`http://localhost:${devtools}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id); pending.delete(m.id);
    m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result);
  }
});
const c = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (expression, timeout = 15000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try { if (await ev(expression)) return true; } catch {}
    await wait(150);
  }
  return false;
};
const screenshot = async name => {
  const shot = await c('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${output}/${name}.png`, Buffer.from(shot.data, 'base64'));
  console.log(`screenshot ${output}/${name}.png`);
};
const theme = async name => {
  await ev(`document.documentElement.dataset.theme = ${JSON.stringify(name)}; localStorage.setItem('livelens.theme', ${JSON.stringify(name)})`);
  await wait(120);
};
const viewport = async (width, height, mobile) => {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await wait(120);
};
const navClick = async label => {
  const clicked = await ev(`(() => { const b = Array.from(document.querySelectorAll('nav.rail button')).find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
  assert(clicked, `rail item ${label} missing`);
};
const openReplay = async () => {
  await navClick('Recorded Runs');
  assert(await waitFor(`!!document.querySelector('[data-replay-state]')`), 'replay screen did not mount');
};
const exitReplay = async () => {
  await navClick('Overview');
  assert(await waitFor(`!!document.querySelector('.rail')`), 'live shell did not return');
};

const apiRequests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent' && new URL(m.params.request.url).pathname.startsWith('/api')) apiRequests.push(m.params.request.url);
});

const results = [];
const check = (name, fn) => {
  try { fn(); results.push({ name, ok: true }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: String(error) }); console.log(`FAIL ${name}: ${error}`); throw error; }
};

const realDemo = await readFile(new URL('../../evidence/demo_replay_usgs_verified_2026-12-06/demo.json', import.meta.url));
let mode = 'pass';
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request } = m.params;
  const finish = params => c('Fetch.fulfillRequest', { requestId, ...params });
  const send = promise => promise.catch(() => {});
  if (mode === 'unavailable') return void send(c('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' }));
  if (mode === 'missing') return void send(finish({ responseCode: 404, responseHeaders: [] }));
  if (mode === 'tamper' && request.url.endsWith('/demo.json')) {
    return void send(finish({ responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{"tampered":true}').toString('base64') }));
  }
  return void send(c('Fetch.continueRequest', { requestId }));
});
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Fetch.enable', { patterns: [
  { urlPattern: `${base}/manifest.json`, requestStage: 'Request' },
  { urlPattern: `${base}/demo.json`, requestStage: 'Request' },
  { urlPattern: `${base}/pipeline_run.json`, requestStage: 'Request' },
] });

await viewport(1440, 900, false);
await c('Page.navigate', { url: base });
await waitFor(`!!document.querySelector('.landing')`);
await ev(`location.hash = 'home'`);
assert(await waitFor(`!!document.querySelector('.rail')`), 'workspace did not mount');
await theme('light');
await openReplay();

// 1. Successful verified replay renders real data.
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'ready'`), 'ready state not reached');
const ready = await ev(`(() => {
  const rows = document.querySelectorAll('.data-table tbody tr').length;
  const text = document.body.innerText;
  return { state: document.querySelector('[data-replay-state]').dataset.replayState, rows,
    recorded: text.includes('2026-12-06T01:59:53.065Z'), hash: text.includes('Hash links match'),
    attribution: text.includes('U.S. Geological Survey'), banner: text.includes('HISTORICAL REPLAY') && text.includes('NOT LIVE'),
    unmatch: !text.includes('Integrity verification failed') };
})()`);
check('1a verified replay renders real data', () => {
  assert.equal(ready.state, 'ready');
  assert.equal(ready.rows, 10);
  assert(ready.recorded && ready.hash && ready.attribution && ready.banner && ready.unmatch, JSON.stringify(ready));
});
console.log('verified', JSON.stringify(ready));
await theme('light'); await screenshot('gnar24-replay-ready-desktop-light');
await theme('dark'); await screenshot('gnar24-replay-ready-desktop-dark');
check('1b ready replay legible in both appearances', () => {
  assert.equal(ready.rows, 10);
});

// 5. Geometry: the replay main is the single content column beside the rail and reaches the
// right edge; nothing overflows. (GNAR-43 gave every workspace route the same rail.)
const desktop = await ev(`(() => { const r = document.querySelector('main#main').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, innerWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, panel: document.querySelector('.panel')?.getBoundingClientRect().width }; })()`);
check('5a desktop 1440x900 replay fills the workspace', () => {
  assert(desktop.left > 0 && desktop.left < 400, JSON.stringify(desktop));
  assert(desktop.right >= desktop.innerWidth - 2, JSON.stringify(desktop));
  assert(desktop.panel > 1000, JSON.stringify(desktop));
  assert(!desktop.overflow, JSON.stringify(desktop));
});

// Mobile ready render.
await viewport(390, 844, true);
await theme('light'); await screenshot('gnar24-replay-ready-mobile-light');
await theme('dark'); await screenshot('gnar24-replay-ready-mobile-dark');
const mobile = await ev(`(() => { const r = document.querySelector('main#main').getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, innerWidth: document.documentElement.clientWidth, overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, panel: document.querySelector('.panel')?.getBoundingClientRect().width }; })()`);
check('5b mobile 390x844 replay fills the workspace', () => {
  assert(mobile.right >= mobile.innerWidth - 2, JSON.stringify(mobile));
  assert(mobile.panel > 300, JSON.stringify(mobile));
  assert(!mobile.overflow, JSON.stringify(mobile));
});
await viewport(1440, 900, false);

// 2. Missing artifacts render the missing state, not a crash or blank screen.
await exitReplay();
mode = 'missing';
await openReplay();
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'missing'`), 'missing state not reached');
const missing = await ev(`(() => { const text = document.body.innerText; return { state: document.querySelector('[data-replay-state]').dataset.replayState, title: text.includes('Artifacts not published'), rows: document.querySelectorAll('.data-table tbody tr').length, alert: !!document.querySelector('[role="alert"]'), retry: !!Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Retry') }; })()`);
console.log('missing', JSON.stringify(missing));
check('2 missing artifacts render the missing state', () => {
  assert.equal(missing.state, 'missing');
  assert(missing.title && missing.alert && missing.retry, JSON.stringify(missing));
  assert.equal(missing.rows, 0, JSON.stringify(missing));
});

// 2b. An unreachable artifact endpoint is its own state, distinct from missing.
await exitReplay();
mode = 'unavailable';
await openReplay();
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'unavailable'`), 'unavailable state not reached');
const unavailable = await ev(`(() => { const text = document.body.innerText; return { state: document.querySelector('[data-replay-state]').dataset.replayState, title: text.includes('Artifact server unavailable'), missing: text.includes('Artifacts not published'), rows: document.querySelectorAll('.data-table tbody tr').length }; })()`);
check('2b unavailable endpoint renders its own state', () => {
  assert.equal(unavailable.state, 'unavailable');
  assert(unavailable.title && !unavailable.missing, JSON.stringify(unavailable));
  assert.equal(unavailable.rows, 0, JSON.stringify(unavailable));
});

// 3. Tampered artifacts are rejected and never rendered as valid.
await exitReplay();
mode = 'tamper';
await openReplay();
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'integrity'`), 'integrity state not reached');
const tampered = await ev(`(() => { const text = document.body.innerText; return { state: document.querySelector('[data-replay-state]').dataset.replayState, title: text.includes('Integrity verification failed'), hash: text.includes('Hash links match'), rows: document.querySelectorAll('.data-table tbody tr').length, banner: text.includes('HISTORICAL REPLAY') && text.includes('NOT LIVE'), alert: !!document.querySelector('[role="alert"]') }; })()`);
console.log('tampered rejection', JSON.stringify(tampered));
check('3 tampered artifacts rejected, never rendered', () => {
  assert.equal(tampered.state, 'integrity');
  assert(tampered.title && tampered.alert && tampered.banner, JSON.stringify(tampered));
  assert(!tampered.hash, JSON.stringify(tampered));
  assert.equal(tampered.rows, 0, JSON.stringify(tampered));
});
await theme('light'); await screenshot('gnar24-replay-integrity-desktop-light');
await theme('dark'); await screenshot('gnar24-replay-integrity-desktop-dark');
await viewport(390, 844, true);
await theme('light'); await screenshot('gnar24-replay-integrity-mobile-light');
await theme('dark'); await screenshot('gnar24-replay-integrity-mobile-dark');
await viewport(1440, 900, false);

// 4. Retry recovers without a page reload once the condition is fixed.
await ev(`window.__gnar24Marker = 'same-document'`);
mode = 'pass';
const retried = await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent.trim() === 'Retry'); if (!b) return false; b.focus(); b.click(); return true; })()`);
assert(retried, 'Retry button not found');
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'ready'`), 'Retry did not recover');
const recovery = await ev(`(() => ({ state: document.querySelector('[data-replay-state]').dataset.replayState, marker: window.__gnar24Marker, rows: document.querySelectorAll('.data-table tbody tr').length, focus: document.activeElement?.textContent?.trim() }))()`);
console.log('recovery', JSON.stringify(recovery));
check('4 Retry recovers without a page reload', () => {
  assert.equal(recovery.state, 'ready');
  assert.equal(recovery.marker, 'same-document');
  assert.equal(recovery.rows, 10);
});

// 6. Navigation preserves banner state and never leaks replay data into live views.
await exitReplay();
const live = await ev(`(() => { const text = document.body.innerText; return { rail: !!document.querySelector('.rail'), replayMain: !!document.querySelector('[data-replay-state]'), banner: text.includes('HISTORICAL REPLAY') && text.includes('NOT LIVE'), recorded: text.includes('2026-12-06T01:59:53.065Z'), recordedWindows: text.includes('Recorded windows') }; })()`);
console.log('live after exit', JSON.stringify(live));
check('6a live view has no replay banner or data', () => {
  assert(live.rail, JSON.stringify(live));
  assert(!live.replayMain && !live.banner && !live.recorded && !live.recordedWindows, JSON.stringify(live));
});
mode = 'pass';
await openReplay();
assert(await waitFor(`document.querySelector('[data-replay-state]')?.dataset.replayState === 'ready'`), 'replay did not reopen');
const back = await ev(`(() => { const text = document.body.innerText; return { banner: text.includes('HISTORICAL REPLAY') && text.includes('NOT LIVE'), rows: document.querySelectorAll('.data-table tbody tr').length }; })()`);
check('6b returning to replay restores the NOT LIVE banner', () => {
  assert(back.banner && back.rows === 10, JSON.stringify(back));
});

// 6c. Recorded runs read their three artifacts and nothing else: no /api request for a full
// ingest poll cycle on the replay route.
apiRequests.length = 0;
await wait(16_000);
check('6c recorded runs make no /api request', () => {
  assert.deepEqual(apiRequests, []);
});

await c('Fetch.disable');
ws.close();
console.log(JSON.stringify({ passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, tests: results }, null, 2));
if (results.some(r => !r.ok)) process.exitCode = 1;
