/**
 * Global motion + loading system checks (GNAR-64). Runs against the built bundle over CDP,
 * alongside the rest of the release gate (seeded API + vite preview + Chrome).
 *
 * Proves, with measured values rather than "looks right":
 *  - route content entrance: opacity/transform animate over 180–220ms, content stays
 *    interactive, no overlay blocks it, and focus is not lost;
 *  - duplicate-submission guard: five fast clicks on Validate fire exactly one request;
 *  - background refresh keeps the existing rows instead of flashing a skeleton;
 *  - slow-3G: skeletons + contextual messages appear only on routes that really fetch, never
 *    on the synchronous public routes, never a full-page overlay or an empty root;
 *  - prefers-reduced-motion collapses every duration to 0s and disables the entrance;
 *  - geometry (header, logo, stage cards, playback control, status line) is unchanged and
 *    stable within 0.5px across a step change and both themes at 390 and 1440.
 *
 * Every assertion is measured from the DOM; the JSON dump lands in SCREENSHOT_DIR.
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
const networkLog = [];
const held = [];            // replay artifact request ids paused for the timeout assertion
let holdArtifacts = false;
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent') networkLog.push({ url: m.params.request.url, method: m.params.request.method });
  if (m.method === 'Fetch.requestPaused') {
    const { requestId, request } = m.params;
    if (holdArtifacts && /\/(manifest|demo|pipeline_run)\.json$/.test(request.url)) held.push(requestId);
    else c('Fetch.continueRequest', { requestId }).catch(() => {});
    return;
  }
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const poll = async (fn, timeout = 8000, interval = 90) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await fn()) return true; await wait(interval); } return false; };

const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const setTheme = theme => ev(`(() => { document.documentElement.dataset.theme = ${JSON.stringify(theme)}; localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}); return true; })()`);
const setReducedMotion = reduce => c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
const setSlow3G = on => c('Network.emulateNetworkConditions', on
  ? { offline: false, latency: 400, downloadThroughput: 400 * 1024 / 8, uploadThroughput: 400 * 1024 / 8, connectionType: 'cellular3g' }
  : { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1, connectionType: 'none' });

const rectOf = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const realClick = async selector => {
  const r = await rectOf(selector);
  if (!r) throw Error(`missing ${selector}`);
  const x = r.x + r.w / 2; const y = r.y + r.h / 2;
  await c('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await c('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await c('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};
const clickByText = async (selector, text) => {
  const ok = await ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => (n.textContent || '').includes(${JSON.stringify(text)})); if (!el) return false; const r = el.getBoundingClientRect(); window.__ct = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; return true; })()`);
  if (!ok) throw Error(`no ${selector} with text ${text}`);
  const p = await ev('window.__ct');
  await c('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await c('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await c('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};

const overlayProbe = `(() => {
  const iw = innerWidth, ih = innerHeight; const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' || cs.pointerEvents === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width >= iw - 1 && r.height >= ih - 1 && r.top <= 1 && r.left <= 1 && Number(cs.zIndex) >= 1 && cs.visibility !== 'hidden' && cs.opacity !== '0') bad.push({ cls: String(el.className), z: cs.zIndex });
  }
  return bad;
})()`;
const emptyRoot = `document.getElementById('root')?.innerHTML.trim().length || 0`;

const waitSourcesLoaded = async () => {
  const ok = await poll(() => ev(`Boolean(document.querySelector('.source-row [data-action="validate"]'))`), 12000, 120);
  return ok;
};

const results = {};
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Fetch.enable', { patterns: [{ urlPattern: '*manifest.json*' }, { urlPattern: '*demo.json*' }, { urlPattern: '*pipeline_run.json*' }] });
await c('Page.addScriptToEvaluateOnNewDocument', { source: `window.__cls = 0; window.__clsEntries = []; try { new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) { window.__cls += e.value; window.__clsEntries.push({ value: e.value, at: e.startTime, sources: (e.sources || []).map(s => s.node ? (s.node.nodeName + '.' + (s.node.className || '')) : null) }); } }).observe({ type: 'layout-shift', buffered: true }); } catch {}` });
await setViewport(1440, 900);
await setReducedMotion(false);

// ---------------------------------------------------------------- route entrance (public)
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content') && document.querySelector('.public-nav a[href="#playground"]'))`));
  await setTheme('light');
  await wait(300);
  await ev(`(() => { const l = document.querySelector('.public-nav a[href="#playground"]'); l.focus(); l.click(); return true; })()`);
  let minOpacity = 1; let animInfo = null; let duringPE = 'auto';
  const tc = Date.now();
  while (Date.now() - tc < 340) {
    const st = await ev(`(() => { const el = document.querySelector('.route-content'); const cs = getComputedStyle(el); const a = el.getAnimations().find(x => x.animationName === 'route-enter'); return { o: Number(cs.opacity), d: a ? a.effect.getComputedTiming().duration : null, s: a ? a.playState : null, pe: cs.pointerEvents }; })()`);
    minOpacity = Math.min(minOpacity, st.o);
    if (st.d != null) animInfo = { duration: st.d, state: st.s };
    if (st.pe) duringPE = st.pe;
    await wait(18);
  }
  await wait(220);
  const settled = await ev(`Number(getComputedStyle(document.querySelector('.route-content')).opacity)`);
  const duringOverlay = await ev(overlayProbe);
  const active = await ev(`(() => { const a = document.activeElement; return { tag: a?.tagName, inNav: Boolean(a && a.closest('.public-bar')) }; })()`);
  const hashOk = await ev(`location.hash`);
  const rmNow = await ev(`matchMedia('(prefers-reduced-motion: reduce)').matches`);
  results.entrancePublic = { minOpacity, settled, animationDurationMs: animInfo?.duration ?? null, animationState: animInfo?.state ?? null, duringPointerEvents: duringPE, duringOverlay, hash: hashOk, focus: active, reducedMotion: rmNow };
  assert.ok(minOpacity < 0.99, `content entrance was not observed (min opacity ${minOpacity})`);
  assert.ok(Math.abs(settled - 1) < 0.001, `content did not settle at opacity 1 (${settled})`);
  assert.ok(animInfo && animInfo.duration >= 180 && animInfo.duration <= 220, `route entrance animation duration ${animInfo?.duration}ms not in 180–220ms`);
  assert.equal(duringPE, 'auto', 'content interaction must not be blocked during entrance');
  assert.equal(duringOverlay.length, 0, `no overlay may block the page during entrance: ${JSON.stringify(duringOverlay)}`);
  assert.ok(active.inNav, `focus left the navigation after route change (${JSON.stringify(active)})`);
  assert.equal(hashOk.includes('playground'), true, 'route did not change to playground');
}

// ------------------------------- every route in the sequence animates exactly one 180ms entrance
/** Clears the entrance class, performs one navigation, and samples the animations that start. */
async function entranceOn(navigate) {
  await ev(`document.querySelectorAll('.route-content').forEach(el => el.classList.remove('route-enter'))`);
  await navigate();
  let best = { count: 0, durations: [], minOpacity: 1 };
  for (let i = 0; i < 18; i += 1) {
    const st = await ev(`(() => { const els = [...document.querySelectorAll('.route-content')]; const anims = els.flatMap(el => el.getAnimations().filter(a => a.animationName === 'route-enter')); return { count: anims.length, durations: anims.map(a => a.effect.getComputedTiming().duration), minOpacity: els.length ? Math.min(...els.map(el => Number(getComputedStyle(el).opacity))) : 1 }; })()`);
    if (st.count > best.count) best = st;
    if (st.count > 0) { await wait(60); break; }
    await wait(14);
  }
  await wait(220);
  return best;
}
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#playground` });
  await poll(() => ev(`Boolean(document.querySelector('.public-nav') && document.querySelector('.pg-stage'))`), 9000);
  await wait(300);
  const checkerLink = `document.querySelector('.public-nav a[href="#playground"], .pg-tabs a[href="#playground/architecture"], a[href="#playground/architecture"]')`;
  const sequence = [];
  const record = (label, result) => {
    sequence.push({ label, count: result.count, duration: result.durations[0] ?? null, minOpacity: result.minOpacity });
    assert.equal(result.count, 1, `${label} must start exactly one content entrance (saw ${result.count})`);
    assert.equal(result.durations[0], 180, `${label} entrance duration ${result.durations[0]}ms != 180ms`);
    assert.ok(result.minOpacity < 0.99, `${label} entrance did not paint from opacity 0 (min ${result.minOpacity})`);
  };
  record('playground->checker', await entranceOn(() => ev(`(() => { const a = document.querySelector('a[href="#playground/architecture"]'); a.click(); return true; })()`)));
  assert.ok(await poll(() => ev(`Boolean(document.querySelector('[data-route="architecture"]'))`), 6000), 'checker rendered');
  record('checker->playground', await entranceOn(() => ev(`(() => { const a = document.querySelector('a[href="#playground"]'); a.click(); return true; })()`)));
  assert.ok(await poll(() => ev(`Boolean(document.querySelector('.pg-stage'))`), 6000), 'walkthrough returned');
  record('playground->checker (again)', await entranceOn(() => ev(`(() => { const a = document.querySelector('a[href="#playground/architecture"]'); a.click(); return true; })()`)));
  const headerStable = await ev(`Boolean(document.querySelector('.public-bar .brand'))`);
  results.entranceSequence = { sequence, headerStable };
  assert.ok(headerStable, 'the public header survived the checker round trip');
}

// --------------------------------------------------------------- route entrance (workspace) + duplicate guard
{
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#home` });
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 9000);
  await wait(300);
  await ev(`(() => { const b = [...document.querySelectorAll('.rail .nav')].find(n => (n.textContent||'').includes('Sources')); b.focus(); b.click(); return true; })()`);
  let min2 = 1; let animInfo2 = null;
  const tc2 = Date.now();
  while (Date.now() - tc2 < 340) {
    const st = await ev(`(() => { const el = document.querySelector('.route-content'); const cs = getComputedStyle(el); const a = el.getAnimations().find(x => x.animationName === 'route-enter'); return { o: Number(cs.opacity), d: a ? a.effect.getComputedTiming().duration : null }; })()`);
    min2 = Math.min(min2, st.o);
    if (st.d != null) animInfo2 = { duration: st.d };
    await wait(18);
  }
  await wait(220);
  const settled2 = await ev(`Number(getComputedStyle(document.querySelector('.route-content')).opacity)`);
  const indicator = await ev(`(() => { const el = document.querySelector('.nav-indicator'); if (!el) return null; const cs = getComputedStyle(el); return { opacity: cs.opacity, transform: cs.transform, height: cs.height, transition: cs.transitionDuration }; })()`);
  results.entranceWorkspace = { minOpacity: min2, settled: settled2, animationDurationMs: animInfo2?.duration ?? null, indicator };
  assert.ok(Math.abs(settled2 - 1) < 0.001, 'workspace content did not settle');
  assert.ok(animInfo2 && animInfo2.duration >= 180 && animInfo2.duration <= 220, `workspace entrance animation duration ${animInfo2?.duration}ms not in 180–220ms`);
  assert.ok(indicator && indicator.opacity === '1', 'active nav indicator not visible');
  assert.ok(/[0-9.]+s/.test(indicator.transition), 'nav indicator has a transition (moves, not blinks)');

  // duplicate-submission: five fast Validate clicks fire exactly one request.
  assert.ok(await waitSourcesLoaded(), 'sources rows + Validate control loaded');
  await wait(300);
  const before = networkLog.length;
  for (let i = 0; i < 5; i += 1) { await realClick('.source-row [data-action="validate"]'); await wait(30); }
  await wait(2500);
  const validateCalls = networkLog.slice(before).filter(r => r.method === 'POST' && /\/sources\/[^/]+\/validate$/.test(r.url));
  results.duplicateValidate = { requests: validateCalls.length, clicks: 5 };
  assert.equal(validateCalls.length, 1, `five Validate clicks must fire exactly one request (got ${validateCalls.length})`);

  // background refresh preserves content (no skeleton flash, rows never clear).
  assert.ok(await ev(`Boolean(document.querySelector('[aria-label="Refresh sources"]'))`), 'refresh control present');
  const rs = []; const tr = Date.now();
  await realClick('[aria-label="Refresh sources"]');
  while (Date.now() - tr < 1400) {
    rs.push(await ev(`[document.querySelectorAll('.source-row').length, document.querySelectorAll('.skeleton-rows').length]`));
    await wait(30);
  }
  const minRows = Math.min(...rs.map(r => r[0]));
  const maxSkel = Math.max(...rs.map(r => r[1]));
  results.refreshPreserve = { minRows, maxSkeleton: maxSkel, samples: rs.length };
  assert.ok(minRows >= 1, 'existing rows were cleared during a background refresh');
  assert.equal(maxSkel, 0, 'a background refresh must not flash a skeleton');
}

// ------------------------------------------------------------- slow-3G synchronous vs async
{
  await setSlow3G(true);
  // Public landing is synchronous and already cached: navigate in-app (brand click), expect no
  // skeleton, no spinner and a never-empty root even on a slow link.
  await ev(`(() => { const b = document.querySelector('.topbar .brand, .topbar a[aria-label], .brand'); if (b) b.click(); return true; })()`);
  await poll(() => ev(`Boolean(document.querySelector('.route-content') && !document.querySelector('.rail'))`), 8000);
  let publicSkeletons = 0; let publicEmpty = 0; let publicOverlays = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 1600) {
    publicSkeletons = Math.max(publicSkeletons, await ev(`document.querySelectorAll('.skeleton-rows').length`));
    if (await ev(emptyRoot) < 10) publicEmpty += 1;
    publicOverlays = Math.max(publicOverlays, (await ev(overlayProbe)).length);
    await wait(120);
  }
  results.slowPublic = { skeletons: publicSkeletons, emptyFrames: publicEmpty, overlays: publicOverlays };
  assert.equal(publicSkeletons, 0, 'no loading chrome on the synchronous public landing');
  assert.equal(publicOverlays, 0, 'no full-page overlay on public landing');
  assert.equal(publicEmpty, 0, 'public landing never rendered an empty root');

  // Async workspace Sources: deferral-then-skeleton, then real rows, in-app navigation.
  await ev(`document.querySelector('.public-nav a[href="#home"]')?.click()`);
  await poll(() => ev(`Boolean(document.querySelector('.rail'))`), 9000);
  const navStart = Date.now();
  await clickByText('.rail .nav', 'Sources');
  let sawSkeleton = false; let skeletonAt = null;
  const tSkel = Date.now();
  while (Date.now() - tSkel < 6000) {
    if (await ev(`document.querySelectorAll('.skeleton-rows').length > 0`)) { sawSkeleton = true; skeletonAt = Date.now() - navStart; break; }
    await wait(40);
  }
  const contentOk = await poll(() => ev(`document.querySelectorAll('.source-row').length > 0 || Boolean(document.querySelector('.state-note.error'))`), 20000, 120);
  const contentAt = contentOk ? Date.now() - navStart : null;
  const sourcesDiagnostic = await ev(`(() => ({ rows: document.querySelectorAll('.source-row').length, error: Boolean(document.querySelector('.state-note.error')) }))()`);
  results.slowSources = { sawSkeleton, skeletonMs: skeletonAt, contentMs: contentAt, diagnostic: sourcesDiagnostic };
  assert.ok(sawSkeleton, 'async Sources panel must show a skeleton while it fetches on slow 3G');
  assert.ok(contentOk, 'async Sources panel must resolve to real rows');
  assert.equal(sourcesDiagnostic.rows > 0, true, 'slow load resolved to rows, not an error');
  await setSlow3G(false);
}

// --------------------------------------------------------------- reduced motion collapse
{
  await setReducedMotion(true);
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#home` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 8000);
  await wait(300);
  const dur = await ev(`getComputedStyle(document.documentElement).getPropertyValue('--duration-standard').trim()`);
  const micro = await ev(`getComputedStyle(document.documentElement).getPropertyValue('--duration-micro').trim()`);
  const entranceAnim = await ev(`getComputedStyle(document.querySelector('.route-content')).animationName`);
  results.reducedMotion = { durationStandard: dur, durationMicro: micro, entranceAnimation: entranceAnim };
  assert.equal(dur, '0ms', `--duration-standard must collapse to 0ms (got ${dur})`);
  assert.equal(micro, '0ms', '--duration-micro must collapse to 0ms');
  assert.equal(entranceAnim, 'none', 'route entrance must not animate under reduced motion');
  await setReducedMotion(false);
}

// --------------------------------------------------------- CLS: loading must reserve its space
/** Measures layout shift through a full load of one route at one width, with the observer
 * installed before the document exists. Only real PerformanceObserver entries count. */
async function measureCls(label, width, height, hash, readyExpression) {
  await setViewport(width, height);
  await c('Page.navigate', { url: 'about:blank' });
  await wait(80);
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#${hash}` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  const ready = await poll(() => ev(readyExpression), 20000, 80);
  await wait(900);
  const entries = await ev(`window.__clsEntries || []`);
  const cls = Number(entries.reduce((sum, e) => sum + e.value, 0).toFixed(4));
  return { label, width, height, ready, cls, entries: entries.slice(0, 6) };
}
{
  const cases = [];
  for (const width of [390, 768]) {
    const height = width === 390 ? 844 : 1024;
    cases.push(await measureCls('replay', width, height, 'replay', `Boolean(document.querySelector('[data-replay-state="ready"]'))`));
    cases.push(await measureCls('workspace', width, height, 'home', `document.querySelectorAll('.metric').length >= 3`));
  }
  results.layoutShift = cases;
  for (const item of cases) {
    assert.ok(item.ready, `${item.label} at ${item.width} did not finish loading`);
    assert.ok(item.cls <= 0.02, `${item.label} CLS at ${item.width} is ${item.cls}, above the 0.02 budget: ${JSON.stringify(item.entries)}`);
  }
}

// ------------------------------------------------ timeout is a timeout, never an integrity failure
{
  await setViewport(1363, 900);
  holdArtifacts = true;
  const started = Date.now();
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#replay` });
  await poll(() => ev(`Boolean(document.querySelector('.route-content'))`), 9000);
  const shown = await poll(() => ev(`Boolean(document.querySelector('.state-note.error'))`), 15000, 100);
  const elapsedMs = Date.now() - started;
  const title = await ev(`(document.querySelector('.panel-head h2')?.textContent || '')`);
  const text = await ev(`(document.querySelector('.state-note.error')?.textContent || '')`);
  const retryVisible = await ev(`Boolean(document.querySelector('.panel button.action'))`);
  results.timeoutState = { shown, elapsedMs, title, text, retryVisible };
  assert.ok(shown, 'a hanging replay request must reach an error state, not an endless skeleton');
  assert.ok(elapsedMs >= 9000 && elapsedMs <= 14000, `timeout fired after ${elapsedMs}ms, expected ~10s`);
  assert.equal(title, 'Replay request timed out', `timeout panel title was "${title}"`);
  assert.match(text, /timed out|did not answer within 10 seconds/i, 'timeout wording must name the timeout');
  assert.doesNotMatch(text, /may be altered or from a different run/i, 'a timeout must not accuse the data of alteration');
  assert.doesNotMatch(text, /Integrity verification failed/i, 'a timeout must never render the integrity message');
  assert.ok(retryVisible, 'the timeout state must offer Retry');
  // Retry works: release the artifacts and click once.
  holdArtifacts = false;
  for (const requestId of held.splice(0)) await c('Fetch.failRequest', { requestId, errorReason: 'Aborted' }).catch(() => {});
  await ev(`(() => { const b = [...document.querySelectorAll('.panel button.action')].find(n => (n.textContent || '').includes('Retry')); b?.click(); return true; })()`);
  const recovered = await poll(() => ev(`Boolean(document.querySelector('[data-replay-state="ready"]'))`), 12000, 100);
  results.timeoutRetry = { recovered };
  assert.ok(recovered, 'Retry from the timeout state must reload the recorded run');
}

// ----------------------------------------------------------------------------- geometry
const GEOM = `(() => {
  const pick = (sel, all) => { const els = all ? [...document.querySelectorAll(sel)] : [document.querySelector(sel)].filter(Boolean); return els.map(el => { const r = el.getBoundingClientRect(); return [Math.round(r.left*100)/100, Math.round(r.top*100)/100, Math.round(r.width*100)/100, Math.round(r.height*100)/100]; }); };
  return { header: pick('.public-bar')[0], logo: pick('.brand .logo svg')[0], stages: pick('.pg-stage', true), toggle: pick('[data-control="toggle"]')[0], status: pick('.reconciliation')[0] };
})()`;
const driftOf = (a, b) => {
  const bad = []; const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i += 1) for (let k = 0; k < 4; k += 1) { const d = Math.abs((a[i]?.[k] ?? 0) - (b[i]?.[k] ?? 0)); if (d > 0.5) bad.push({ i, k, delta: Number(d.toFixed(2)) }); }
  return bad;
};
const driftPos = (a, b) => { const bad = []; const n = Math.max(a.length, b.length); for (let i = 0; i < n; i += 1) for (const k of [0,1]) { const d = Math.abs((a[i]?.[k] ?? 0) - (b[i]?.[k] ?? 0)); if (d > 0.5) bad.push({ i, k, delta: Number(d.toFixed(2)) }); } return bad; };
{
  const geo = { checks: [] };
  for (const width of [390, 1440]) {
    await setViewport(width, 900);
    for (const theme of ['light', 'dark']) {
      await c('Page.navigate', { url: `${base}/?t=${Date.now()}#playground` });
      await poll(() => ev(`Boolean(document.querySelector('.pg-stage') && document.querySelector('.public-bar'))`), 9000);
      await setTheme(theme);
      await wait(350);
      const before = await ev(GEOM);
      if (await ev(`Boolean(document.querySelector('[data-control="step"]'))`)) { await realClick('[data-control="step"]'); await wait(500); }
      const after = await ev(GEOM);
      const drift = { stages: driftOf(before.stages, after.stages), toggle: driftPos(before.toggle ? [before.toggle] : [], after.toggle ? [after.toggle] : []), status: driftPos(before.status ? [before.status] : [], after.status ? [after.status] : []) };
      const headerH = before.header?.[3]; const logoW = before.logo?.[2];
      geo.checks.push({ width, theme, headerHeight: headerH, logoSize: logoW, stageCount: before.stages.length, drift });
      assert.ok(Math.abs(headerH - 64) <= 0.5, `header height ${headerH} != 64 (${width}/${theme})`);
      assert.ok(Math.abs(logoW - 28) <= 0.5, `logo size ${logoW} != 28 (${width}/${theme})`);
      assert.equal(drift.stages.length, 0, `stage cards drifted >0.5px (${width}/${theme}): ${JSON.stringify(drift.stages)}`);
      assert.equal(drift.toggle.length, 0, `playback control drifted >0.5px (${width}/${theme})`);
      assert.equal(drift.status.length, 0, `status line drifted >0.5px (${width}/${theme})`);
    }
  }
  results.geometry = geo;
}

await setViewport(1440, 900);
await writeFile(`${out}/motion-loading-harness.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
console.log('OK — motion & loading: entrance, duplicate guard, refresh-preserve, slow-3G, reduced-motion, geometry');
ws.close();
