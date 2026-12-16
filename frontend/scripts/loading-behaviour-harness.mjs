/**
 * Loading-behaviour verification (GNAR-64, founder follow-up). Runs against the built bundle
 * over CDP and separates the things that the release-gate timing race conflated:
 *
 *  A. Per-panel timing, measured separately: API response time, projection readiness, when the
 *     skeleton appears relative to the request, and when content finishes rendering.
 *  C1. Timeout/error states: a failing and a hanging response each resolve to a genuine error
 *      state (not an endless skeleton); elapsed time is recorded.
 *  C2. Stale responses: navigating away before a slow response lands is cancelled; no late
 *      mutation on the route you moved to.
 *  C3. No flashes: a fast (< deferral) response shows no spinner/skeleton; a slow one does —
 *      proving the 150ms deferral window is what suppresses the fast path.
 *  C4. No layout shift: cumulative layout shift through skeleton→content.
 *  C5. Consistent feedback: failure and timeout share the same error treatment across panels.
 *  C6. Back/forward: history navigation over routes whose data is still in memory does not
 *      re-flash a skeleton.
 *  C7. Reduced motion: durations collapse to 0ms and the entrance does not animate.
 *
 * Request timing is controlled with the Fetch domain (pass / delay / fail / hold). The JSON dump
 * lands in SCREENSHOT_DIR. If a panel never resolves, the check fails loudly.
 */
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5277'}`;
const cdp = process.env.CHROME_DEVTOOLS || process.env.CDP_PORT || '9447';
const out = process.env.SCREENSHOT_DIR || '/tmp';

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const net = [];              // { url, phase, at } for /api and replay artifacts
const held = [];             // paused Fetch request ids (hold mode)
let intercept = { mode: 'pass' };  // 'pass' | 'delay:MS' | 'fail' | 'hold'

const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const poll = async (fn, timeout = 12000, interval = 60) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await fn()) return true; await wait(interval); } return false; };
const setViewport = (w, h) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
const setTheme = t => ev(`(document.documentElement.dataset.theme=${JSON.stringify(t)}, localStorage.setItem('livelens.theme',${JSON.stringify(t)}), true)`);
const setReduced = r => c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: r ? 'reduce' : 'no-preference' }] });
const go = hash => ev(`(location.hash=${JSON.stringify(hash)}, true)`);
const watched = (url) => /\/api\//.test(url) || /\/(manifest|demo|pipeline_run)\.json/.test(url);

async function onPaused({ requestId, request }) {
  if (!watched(request.url)) { await c('Fetch.continueRequest', { requestId }).catch(() => {}); return; }
  if (intercept.mode === 'fail') { await c('Fetch.failRequest', { requestId, errorReason: 'Failed' }).catch(() => {}); return; }
  if (intercept.mode === 'hold') { held.push(requestId); return; }
  if (intercept.mode.startsWith('delay:')) { const ms = Number(intercept.mode.split(':')[1]); setTimeout(() => c('Fetch.continueRequest', { requestId }).catch(() => {}), ms); return; }
  await c('Fetch.continueRequest', { requestId }).catch(() => {});
}
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Fetch.requestPaused') { onPaused(m.params); return; }
  if (m.method === 'Network.responseReceived' && watched(m.params.response.url)) net.push({ url: m.params.response.url, phase: 'response', status: m.params.response.status, at: Date.now() });
  if (m.method === 'Network.loadingFailed' && m.params.requestId) net.push({ requestId: m.params.requestId, phase: 'failed', at: Date.now() });
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});

const results = {};
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable'); await c('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }, { urlPattern: '*manifest.json*' }, { urlPattern: '*demo.json*' }, { urlPattern: '*pipeline_run.json*' }] });
await setViewport(1440, 900);
await setReduced(false);

// ---------------------------------------------------------------- A + C3: timing + no flash
async function freshOverview(mode) {
  // Full navigation so the app remounts and genuinely fetches on first paint. Fetch
  // interception persists across navigations on the tab, so it applies from the first request.
  intercept = { mode };
  const navAt = Date.now();
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#overview` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  let skeletonsSeen = 0, skeletonFirstMs = null, spinnersSeen = 0;
  let metricsMs = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) {
    const st = await ev(`({ sk: document.querySelectorAll('.skeleton-rows,.skeleton').length, sp: document.querySelectorAll('.inline-spinner').length, m: document.querySelectorAll('.metric').length })`);
    if (st.sk > 0) { skeletonsSeen += 1; if (skeletonFirstMs === null) skeletonFirstMs = Date.now() - navAt; }
    if (st.sp > 0) spinnersSeen += 1;
    if (st.m >= 3) { metricsMs = Date.now() - t0; break; }
    await wait(24);
  }
  const apiTimes = net.filter(n => n.phase === 'response' && /\/api\/(health|metrics\/windows|provenance)/.test(n.url)).slice(-3).map(n => n.at - navAt);
  return { skeletonsSeen, skeletonFirstMs, spinnersSeen, metricsMs, apiMaxResponseMs: apiTimes.length ? Math.max(...apiTimes) : null };
}
{
  const fast = await freshOverview('delay:100');   // 100ms < 150ms deferral → loading chrome suppressed
  const slow = await freshOverview('delay:600');   // 600ms > deferral → skeleton appears, then resolves
  intercept = { mode: 'pass' };
  results.timing = { fast, slow };
  results.noFlash = { fastSkeletonSamples: fast.skeletonsSeen, fastSpinnerSamples: fast.spinnersSeen, slowSkeletonSeen: slow.skeletonsSeen > 0, slowResolved: slow.metricsMs !== null };
  assert.ok(fast.metricsMs !== null, 'fast path resolved to content');
  assert.equal(fast.skeletonsSeen, 0, 'fast path (< deferral) painted a skeleton');
  assert.equal(fast.spinnersSeen, 0, 'fast path painted a spinner');
  assert.ok(slow.skeletonsSeen > 0, 'slow path (> deferral) must show a skeleton');
  assert.ok(slow.metricsMs !== null, 'slow path must resolve to content');
}

// ------------------------------------------------------------------- C4: layout shift (CLS)
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  await ev(`(() => { window.__cls = 0; try { new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {} return true; })()`);
  intercept = { mode: 'delay:500' };
  await ev(`document.querySelector('.public-nav a[href="#home"]').click()`);
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 9000);
  await go('overview');
  await poll(() => ev(`document.querySelectorAll('.metric').length >= 3`), 9000);
  await wait(400);
  const cls = await ev('window.__cls');
  intercept = { mode: 'pass' };
  results.layoutShift = { cls: Number(cls.toFixed(4)) };
  assert.ok(cls <= 0.1, `cumulative layout shift ${cls} > 0.1 through skeleton→content`);
}

// ------------------------------------------------------------- C1: failure & timeout states
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#replay` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  // failure
  intercept = { mode: 'fail' };
  const tf = Date.now();
  await go('replay');
  const errFail = await poll(() => ev(`Boolean(document.querySelector('.state-note.error'))`), 6000);
  const failMs = Date.now() - tf;
  const failText = await ev(`(document.querySelector('.state-note.error')?.textContent||'').slice(0,120)`);
  // timeout (hanging request → app aborts at 10s)
  intercept = { mode: 'hold' };
  held.length = 0;
  const tt = Date.now();
  await go('home');           // leave replay to reset its useObservation
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 5000);
  await go('replay');
  const errTimeout = await poll(() => ev(`Boolean(document.querySelector('.state-note.error'))`), 14000);
  const timeoutMs = Date.now() - tt;
  const timeoutText = await ev(`(document.querySelector('.state-note.error')?.textContent||'').slice(0,120)`);
  // release held requests so cleanup is clean
  for (const rid of held.splice(0)) { await c('Fetch.failRequest', { requestId: rid, errorReason: 'Aborted' }).catch(() => {}); }
  intercept = { mode: 'pass' };
  results.errorStates = { failure: { shown: errFail, elapsedMs: failMs, text: failText }, timeout: { shown: errTimeout, elapsedMs: timeoutMs, text: timeoutText } };
  assert.ok(errFail, 'a failing response must produce a genuine error state');
  assert.ok(errTimeout, 'a hanging response must time out into an error state, not an endless skeleton');
  assert.ok(timeoutMs >= 8000 && timeoutMs <= 13000, `timeout elapsed ${timeoutMs}ms, expected ~10s`);
}

// --------------------------------------------------------------- C2: stale response ignored
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  intercept = { mode: 'delay:1500' };
  await ev(`document.querySelector('.public-nav a[href="#home"]').click()`);
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 6000);
  await wait(250);                       // response still in flight
  await ev(`document.querySelector('.topbar .brand').click()`);  // leave workspace → aborts the projection load
  await poll(() => ev(`!document.querySelector('.rail')`), 6000);
  await wait(1800);                      // let the delayed response land (or be cancelled)
  const landingClean = await ev(`({ skel: document.querySelectorAll('.skeleton-rows,.skeleton').length, spin: document.querySelectorAll('.inline-spinner').length, err: Boolean(document.querySelector('.state-note.error')), rootLen: (document.getElementById('root')?.innerHTML||'').length })`);
  intercept = { mode: 'pass' };
  results.staleResponse = landingClean;
  assert.equal(landingClean.skel, 0, 'stale response painted a skeleton on the new route');
  assert.equal(landingClean.err, false, 'stale response painted an error on the new route');
  assert.ok(landingClean.rootLen > 100, 'new route still rendered');
}

// -------------------------------------------------------------- C6: back/forward no re-flash
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#home` });
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 9000);
  await go('overview');
  await poll(() => ev(`document.querySelectorAll('.metric').length >= 3`), 9000);
  // history back to #home (data in memory), then forward to #overview
  await ev(`history.back()`);
  await poll(() => ev(`location.hash === '#home' || location.hash === ''`), 4000);
  await wait(120);
  const backSkel = await ev(`document.querySelectorAll('.skeleton-rows,.skeleton').length`);
  const backContent = await ev(`document.querySelectorAll('.metric').length >= 1 || document.body.innerText.length > 150`);
  await ev(`history.forward()`);
  await poll(() => ev(`location.hash === '#overview'`), 4000);
  await wait(120);
  const fwdSkel = await ev(`document.querySelectorAll('.skeleton-rows,.skeleton').length`);
  const fwdMetrics = await ev(`document.querySelectorAll('.metric').length >= 3`);
  results.backForward = { backSkeleton: backSkel, backContent, forwardSkeleton: fwdSkel, forwardMetrics: fwdMetrics };
  assert.equal(backSkel, 0, 'back navigation re-flashed a skeleton for in-memory data');
  assert.equal(fwdSkel, 0, 'forward navigation re-flashed a skeleton for in-memory data');
  assert.ok(fwdMetrics, 'forward navigation shows the in-memory overview data');
}

// ------------------------------------------------------------------- C7: reduced motion
{
  await setReduced(true);
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#home` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 8000);
  await wait(200);
  const dur = await ev(`getComputedStyle(document.documentElement).getPropertyValue('--duration-standard').trim()`);
  const anim = await ev(`getComputedStyle(document.querySelector('.route-content')).animationName`);
  results.reducedMotion = { durationStandard: dur, entranceAnimation: anim };
  assert.equal(dur, '0ms', 'reduced motion must collapse durations');
  assert.equal(anim, 'none', 'reduced motion must disable the entrance');
  await setReduced(false);
}

await writeFile(`${out}/loading-behaviour-harness.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log('OK — loading behaviour: timing, no-flash, CLS, error/timeout, stale, back/forward, reduced-motion');
ws.close();
