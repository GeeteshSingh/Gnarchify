/**
 * Phase 2A browser harness for the Flume foundation.
 *
 * Runs a real Chrome (headless, SwiftShader software GL) over CDP against the built bundle:
 * landing desktop / tablet / mobile in both themes, onboarding, reduced motion, explicit
 * `?nogl=1`, forced WebGL + WebGL context loss (state continuity), the 40 px Pebble sheet,
 * mobile pager keyboard + touch + stage selection, axe, horizontal overflow and painted
 * canvas coverage. Writes screenshots and results.json to renders/v2-phase2a/.
 *
 * Usage: (cd frontend && npm run build) && node frontend/scripts/phase2a-harness.mjs
 */
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outDir = path.join(root, 'renders/v2-phase2a');
const shotsDir = path.join(outDir, 'shots');
const AXE = process.env.AXE || path.join(root, 'frontend/node_modules/axe-core/axe.min.js');
const CHROME = process.env.CHROME || 'google-chrome';
const PORT = Number(process.env.PHASE2A_PORT || 8483);
const CDP = Number(process.env.PHASE2A_CDP || 9634);

await mkdir(shotsDir, { recursive: true });
const axeSource = await readFile(AXE, 'utf8');

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', dist], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2a-chrome-${process.pid}`, 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitHttp(url, tries = 100) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await sleep(150); }
  throw new Error('timeout waiting for ' + url);
}
await waitHttp(`http://127.0.0.1:${PORT}/`);
await waitHttp(`http://127.0.0.1:${CDP}/json`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const consoleErrors = []; const requests = [];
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
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){} try{ window.__cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); }catch(e){}` });

await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
await sleep(900);
let bump = 0;
const results = { startedAt: new Date().toISOString(), checks: [], shots: [], metrics: {}, errors: [] };
let failures = 0;
function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  if (!ok) { failures++; console.error(`FAIL ${name}`, JSON.stringify(detail ?? '')); }
  else console.log(`ok   ${name}${detail !== undefined ? ' · ' + JSON.stringify(detail).slice(0, 150) : ''}`);
}
const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const setTheme = theme => ev(`(()=>{ localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}); return true; })()`);
const url = (hash = '', query = '') => `http://127.0.0.1:${PORT}/${query}#${hash}`;

async function goto(hash, query, { theme = 'light', width = 1440, height = 900, readySelector = '.fl-stage', timeoutMs = 20000 } = {}) {
  await setViewport(width, height);
  await setTheme(theme);
  requests.length = 0;
  bump += 1;
  const bust = query ? `${query}&_=${bump}` : `?_=${bump}`;
  await c('Page.navigate', { url: url(hash, bust) });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(150);
    let ready = false;
    try {
      ready = await ev(`(()=>{ const el = document.querySelector(${JSON.stringify(readySelector)}); if (!el) return false; if (${JSON.stringify(readySelector)} === '.fl-stage') return el.dataset.backend !== 'pending' && el.dataset.ready === 'true'; return true; })()`);
    } catch { ready = false; }
    if (ready) break;
  }
  await sleep(450);
  return Date.now() - t0;
}

const shot = async (name, fullPage = false) => {
  let params = { format: 'png' };
  if (fullPage) {
    const metrics = await c('Page.getLayoutMetrics');
    const h = Math.ceil(metrics.cssContentSize.height);
    params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: await ev('window.innerWidth'), height: Math.min(h, 4000), scale: 1 } };
  }
  const { data } = await c('Page.captureScreenshot', params);
  const buf = Buffer.from(data, 'base64');
  await writeFile(path.join(shotsDir, name + '.png'), buf);
  results.shots.push(name + '.png');
  return buf;
};

const coverage = async () => ev(`(() => {
  const c = document.querySelector('.fl-stage canvas');
  if (!c) return { error: 'no canvas' };
  const ctx = c.getContext('2d');
  if (!ctx) return { backend: 'webgl', total: 0 };
  let d;
  try { d = ctx.getImageData(0, 0, c.width, c.height).data; } catch (e) { return { error: 'readback failed' }; }
  const r0 = d[0], g0 = d[1], b0 = d[2];
  let n = 0, total = 0;
  for (let y = 0; y < c.height; y += 4) for (let x = 0; x < c.width; x += 4) {
    const i = (y * c.width + x) * 4; total++;
    if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 36) n++;
  }
  return { backend: 'canvas2d', coverage: +(n / total).toFixed(4), width: c.width, height: c.height };
})()`);

const overflow = () => ev(`({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, bodyScrollWidth: document.body.scrollWidth })`);
const axe = async () => {
  await ev(axeSource);
  return ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, target: v.nodes[0]?.target, nodes: v.nodes.length })), incomplete: r.incomplete.map(v => v.id) }))`, true);
};

// ---------------------------------------------------------------- A. layouts, both themes
const CASES = [
  { name: 'landing-desktop', w: 1440, h: 900 },
  { name: 'landing-tablet', w: 768, h: 1024 },
  { name: 'landing-mobile', w: 390, h: 844 },
];
for (const theme of ['light', 'dark']) {
  for (const view of CASES) {
    const t = await goto('', '', { theme, width: view.w, height: view.h });
    const ident = await ev(`({
      h1: document.querySelectorAll('h1').length,
      h1Text: document.querySelector('h1')?.innerText,
      route: document.querySelector('main[data-route]')?.getAttribute('data-route'),
      layout: document.querySelector('.fl-hero')?.getAttribute('class'),
      theme: document.documentElement.dataset.theme,
      scenario: document.querySelector('main[data-route="landing"]')?.getAttribute('data-scenario'),
      backend: document.querySelector('.fl-stage')?.dataset.backend,
      reason: document.querySelector('.fl-stage')?.dataset.backendReason,
      ready: document.querySelector('.fl-stage')?.dataset.ready,
      simChip: !!document.querySelector('[data-testid="simulated-chip"]'),
      labels: document.querySelectorAll('.fl-label').length,
      tabs: document.querySelectorAll('[role="tab"]').length,
    })`);
    const cov = await coverage();
    const ov = await overflow();
    check(`${view.name}-${theme} identity`, ident.h1 === 1 && ident.route === 'landing' && ident.theme === theme && ident.ready === 'true' && ident.simChip, ident);
    check(`${view.name}-${theme} canvas painted`, cov.backend === 'canvas2d' ? cov.coverage > 0.02 : cov.backend === 'webgl', cov);
    check(`${view.name}-${theme} no horizontal overflow`, ov.scrollWidth <= ov.innerWidth + 1, ov);
    check(`${view.name}-${theme} no /api request`, !requests.some(u => /\/api(\/|$|\?)/.test(u)), requests.filter(u => /\/api/.test(u)));
    if (view.w >= 640) check(`${view.name}-${theme} five tied stage labels`, ident.labels === 5, ident.labels);
    else check(`${view.name}-${theme} mobile pager has five stage tabs`, ident.tabs === 5, ident.tabs);
    await shot(`${view.name}-${theme}`, view.w < 500 || view.h > 900);
    if (theme === 'light' && view.w === 1440) {
      const paint = await ev(`window.__flumePaintMs ?? null`);
      results.metrics[`paint_${view.name}`] = paint;
      results.metrics[`ready_${view.name}_light_ms`] = t;
    }
  }
}

const CONTRAST_PROBE = `(() => {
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
  for (const el of document.querySelectorAll('.fl-page *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['STYLE', 'SCRIPT', 'NOSCRIPT'].includes(el.tagName)) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const fg = parse(style.color).slice(0, 3);
    const bg = background(el);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 48), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

// ---------------------------------------------------------------- B. axe + contrast + CLS
for (const [label, hash, theme, w, h] of [
  ['landing-desktop-light', '', 'light', 1440, 900],
  ['landing-desktop-dark', '', 'dark', 1440, 900],
  ['landing-mobile-light', '', 'light', 390, 844],
  ['onboarding-desktop-light', 'onboarding', 'light', 1440, 900],
  ['onboarding-mobile-dark', 'onboarding', 'dark', 390, 844],
]) {
  await goto(hash, '', { theme, width: w, height: h, readySelector: hash === 'onboarding' ? '.fl-onboard' : '.fl-stage' });
  const r = await axe();
  check(`axe ${label}`, r.violations.length === 0, r.violations);
  const contrast = await ev(CONTRAST_PROBE);
  check(`painted contrast ${label}`, contrast.failures.length === 0, contrast.failures.length ? contrast.failures : { measured: contrast.measured });
  await sleep(600);
  const cls = await ev(`Math.round((window.__cls || 0) * 10000) / 10000`);
  check(`CLS ${label} <= 0.02`, cls <= 0.02, cls);
  results.metrics[`cls_${label}`] = cls;
}

// 1363 px overflow (tablet-landscape breakpoint boundary) in both themes
for (const theme of ['light', 'dark']) {
  for (const [hash, sel] of [['', '.fl-stage'], ['onboarding', '.fl-onboard']]) {
    await goto(hash, '', { theme, width: 1363, height: 900, readySelector: sel });
    const ov = await overflow();
    check(`overflow 1363 ${hash || 'landing'} ${theme}`, ov.scrollWidth <= ov.innerWidth + 1, ov);
  }
}

// resize across layouts keeps the scene painted and the layout coherent
await goto('', '', { theme: 'light', width: 1440, height: 900 });
const r0 = await ev(`document.querySelector('.fl-hero').classList.contains('fl-hero--desktop')`);
await setViewport(1000, 900); await sleep(600);
const r1 = await ev(`({ cls: document.querySelector('.fl-hero').className, ready: document.querySelector('.fl-stage')?.dataset.ready, backend: document.querySelector('.fl-stage')?.dataset.backend })`);
const r1cov = await coverage();
await setViewport(1440, 900); await sleep(600);
const r2 = await ev(`({ cls: document.querySelector('.fl-hero').className, ready: document.querySelector('.fl-stage')?.dataset.ready })`);
check('resize 1440 -> 1000 -> 1440 switches layout and keeps painting', r0 && r1.cls.includes('fl-hero--tablet') && r1.ready === 'true' && r1cov.coverage > 0.02 && r2.cls.includes('fl-hero--desktop') && r2.ready === 'true', { r0, r1, r1cov, r2 });

// navigation: landing -> playground -> back to landing
await goto('', '', { theme: 'light', width: 1440, height: 900 });
await ev(`Array.from(document.querySelectorAll('.fl-btn')).find(b => /Walk the pipeline/.test(b.textContent)).click()`);
await sleep(800);
const nav1 = await ev(`({ hash: location.hash, route: document.querySelector('main[data-route]')?.getAttribute('data-route') })`);
await c('Runtime.evaluate', { expression: 'history.back()' });
await sleep(900);
const nav2 = await ev(`({ hash: location.hash, route: document.querySelector('main[data-route]')?.getAttribute('data-route'), h1: document.querySelector('h1')?.innerText })`);
check('navigation landing -> playground -> back preserves both routes', nav1.hash === '#playground' && nav1.route === 'playground' && nav2.route === 'landing' && /See the line/.test(nav2.h1), { nav1, nav2 });

// touch targets at 390 on the landing
await goto('', '', { theme: 'light', width: 390, height: 844 });
const targets = await ev(`Array.from(document.querySelectorAll('.fl-cta .fl-btn, .fl-theme, .fl-scenario, .fl-mtab')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18), w: Math.round(r.width), h: Math.round(r.height) }; })`);
const small = targets.filter(t => t.h < 44 || t.w < 44);
check('mobile touch targets >= 44 px', targets.length >= 8 && small.length === 0, small.length ? small : { count: targets.length });

// ---------------------------------------------------------------- C. landing interaction (desktop, light)
await goto('', '', { theme: 'light', width: 1440, height: 900 });
const base = await ev(`({
  scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario,
  selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage,
  pebble: document.querySelector('.fl-pebble')?.dataset.pebble,
  bubble: document.querySelector('.fl-bubble')?.innerText,
  chips: Array.from(document.querySelectorAll('[data-testid="status-chips"] .fl-chip')).map(e => e.innerText),
})`);
check('initial landing reads backlog at Store (warning)', base.scenario === 'backlog' && base.selected === '1' && base.pebble === 'warning', base);
await ev(`document.querySelector('[data-scenario="source-failure"]').click()`);
await sleep(500);
const failure = await ev(`({
  scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario,
  pebble: document.querySelector('.fl-pebble')?.dataset.pebble,
  bubble: document.querySelector('.fl-bubble')?.innerText,
  states: Array.from(document.querySelectorAll('.fl-label')).map(e => e.dataset.stageState),
})`);
check('scenario switch drives Pebble failure + engine stage states', failure.scenario === 'source-failure' && failure.pebble === 'failure' && failure.states.join(',') === 'failed,degraded,degraded,degraded,degraded' && /Collect has failed/.test(failure.bubble), failure);
await shot('landing-desktop-light-failure');
await ev(`document.querySelector('[data-action="recover"]').click()`);
await sleep(450);
const recovery = await ev(`({ scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, bubble: document.querySelector('.fl-bubble')?.innerText })`);
check('recovery signal shows Pebble recovery and settles', recovery.scenario === 'normal' && recovery.pebble === 'recovery' && /coming back/.test(recovery.bubble), recovery);
await shot('landing-desktop-light-recovery');
await sleep(4200);
const settled = await ev(`document.querySelector('.fl-pebble')?.dataset.pebble`);
check('recovery settles to idle after the hold (normal scenario, nothing selected)', settled === 'idle', settled);
await ev(`document.querySelector('.fl-label[data-stage-index="2"]').click()`);
await sleep(400);
const picked = await ev(`({ selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage, bubble: document.querySelector('.fl-bubble')?.innerText, pressed: document.querySelector('.fl-label[data-stage-index="2"]')?.getAttribute('aria-pressed') })`);
check('stage selection updates the reading', picked.selected === '2' && picked.pressed === 'true' && /Clean is working/.test(picked.bubble), picked);
const quarantine = await ev(`(()=>{ document.querySelector('[data-scenario="quarantine"]').click(); return true; })()`);
await sleep(400);
const qread = await ev(`({ pebble: document.querySelector('.fl-pebble')?.dataset.pebble, bubble: document.querySelector('.fl-bubble')?.innerText })`);
check('quarantine scenario shows Pebble waiting', qread.pebble === 'waiting', qread);
void quarantine;

// ---------------------------------------------------------------- D. mobile pager: keyboard, touch, stage selection
await goto('', '', { theme: 'light', width: 390, height: 844 });
const before = await ev(`({
  selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage,
  tab: document.querySelector('[role="tab"][aria-selected="true"]')?.id,
  journey: document.querySelector('[data-testid="journey-context"]')?.innerText,
  pebbleSize: document.querySelector('.fl-mlumen .fl-pebble')?.getBoundingClientRect().width,
})`);
await ev(`document.querySelector('#fl-pager-panel').focus()`);
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await sleep(300);
const afterKey = await ev(`({
  selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage,
  tab: document.querySelector('[role="tab"][aria-selected="true"]')?.id,
  journey: document.querySelector('[data-testid="journey-context"]')?.innerText,
})`);
check('mobile pager keyboard ArrowRight advances the stage', afterKey.selected === '2' && afterKey.tab === 'fl-tab-2' && /Stage 3 of 5/.test(afterKey.journey), { before, afterKey });
await ev(`document.querySelector('[role="tab"][data-stage-index="4"]').click()`);
await sleep(300);
const afterTab = await ev(`({ selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage, tab: document.querySelector('[role="tab"][aria-selected="true"]')?.id })`);
check('mobile pager stage tab selects that stage', afterTab.selected === '4' && afterTab.tab === 'fl-tab-4', afterTab);
const afterSwipe = await (async () => {
  await ev(`(() => { const el = document.querySelector('.fl-pager'); const r = (x) => el.dispatchEvent(new PointerEvent(x, { bubbles: true, clientX: 1, clientY: 1, pointerId: 1 })); r('pointerdown'); el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 300, clientY: 2, pointerId: 1 })); return true; })()`);
  await sleep(300);
  return ev(`document.querySelector('main[data-route="landing"]')?.dataset.selectedStage`);
})();
check('mobile pager touch swipe moves back a stage', afterSwipe === '3', afterSwipe);
check('mobile pager shows 40 px Pebble + journey context', before.pebbleSize === 40 && /Stage \d of 5/.test(before.journey), before);

// ---------------------------------------------------------------- E. reduced motion holds the scene
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await goto('', '', { theme: 'dark', width: 1440, height: 900 });
const rm1 = await ev(`document.querySelector('.fl-stage canvas').toDataURL()`);
await sleep(1300);
const rm2 = await ev(`document.querySelector('.fl-stage canvas').toDataURL()`);
check('reduced motion holds the scene on a static frame', rm1 === rm2 && rm1.length > 2000, { same: rm1 === rm2 });
results.metrics.reducedMotionStatic = rm1 === rm2;
await c('Emulation.setEmulatedMedia', { features: [] });

// ---------------------------------------------------------------- F. explicit ?nogl=1 fallback
await goto('', '?nogl=1', { theme: 'dark', width: 1440, height: 900 });
const nogl = await ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason, ready: document.querySelector('.fl-stage')?.dataset.ready })`);
const noglCov = await coverage();
check('?nogl=1 explicitly uses the Canvas 2D fallback and paints', nogl.backend === 'canvas2d' && nogl.reason === 'no-webgl' && noglCov.coverage > 0.02, { nogl, noglCov });
await ev(`document.querySelector('[data-scenario="quarantine"]').click()`);
await sleep(300);
const noglAfter = await ev(`({ scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario, pebble: document.querySelector('.fl-pebble')?.dataset.pebble })`);
check('fallback stays interactive (scenario change works)', noglAfter.scenario === 'quarantine' && noglAfter.pebble === 'waiting', noglAfter);
await shot('landing-desktop-dark-nogl');

// ---------------------------------------------------------------- G. theme toggle
await goto('', '', { theme: 'light', width: 1440, height: 900 });
const lightUrl = await ev(`document.querySelector('.fl-stage canvas').toDataURL()`);
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(500);
const darkState = await ev(`({ theme: document.documentElement.dataset.theme, stored: localStorage.getItem('livelens.theme'), backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason })`);
const darkUrl = await ev(`document.querySelector('.fl-stage canvas').toDataURL()`);
check('theme toggle switches light -> dark and repaints the scene', darkState.theme === 'dark' && darkState.stored === 'dark' && darkUrl !== lightUrl, darkState);

// ---------------------------------------------------------------- H. forced WebGL + context loss
await goto('', '?flumeForceGl=1&flumePixels=14000&flumeStatic=1', { theme: 'dark', width: 1440, height: 900, timeoutMs: 180000 });
const glState = await ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason, ready: document.querySelector('.fl-stage')?.dataset.ready, firstMs: window.__flumeFirstGlMs ?? null })`);
check('forced WebGL path compiles and renders the shader (software GL, reduced pixel budget)', glState.backend === 'webgl' && glState.ready === 'true', glState);
results.metrics.softwareWebGlFirstFrameMs = glState.firstMs;
const glBuf = await shot('landing-desktop-dark-webgl-forced');
try {
  const cov = JSON.parse(execFileSync('python3', [path.join(here, 'pixel-coverage.py'), path.join(shotsDir, 'landing-desktop-dark-webgl-forced.png'), '0', '340', '1425', '480'], { encoding: 'utf8' }));
  check('forced WebGL canvas painted pixels', cov.coverage > 0.02, cov);
  results.metrics.webglCoverage = cov.coverage;
} catch (e) { check('forced WebGL canvas painted pixels', false, String(e)); }
void glBuf;
await ev(`document.querySelector('[data-scenario="source-failure"]').click()`);
await sleep(300);
const beforeLoss = await ev(`({ scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario, selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, backend: document.querySelector('.fl-stage')?.dataset.backend })`);
const lost = await (async () => {
  await ev(`(() => { const c = document.querySelector('.fl-stage canvas'); const gl = c.getContext('webgl'); const ext = gl && gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); return !!ext; })()`);
  await sleep(900);
  return ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason, ready: document.querySelector('.fl-stage')?.dataset.ready, scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario, selected: document.querySelector('main[data-route="landing"]')?.dataset.selectedStage, pebble: document.querySelector('.fl-pebble')?.dataset.pebble })`);
})();
const lostCov = await coverage();
check('WebGL context loss switches to Canvas 2D without losing state', lost.backend === 'canvas2d' && lost.reason === 'context-lost' && lost.scenario === beforeLoss.scenario && lost.selected === beforeLoss.selected && lost.pebble === beforeLoss.pebble && lostCov.coverage > 0.02, { beforeLoss, lost, lostCov });
await ev(`document.querySelector('[data-action="recover"]').click()`);
await sleep(400);
const afterLoss = await ev(`({ scenario: document.querySelector('main[data-route="landing"]')?.dataset.scenario, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, backend: document.querySelector('.fl-stage')?.dataset.backend })`);
check('fallback after context loss stays interactive', afterLoss.scenario === 'normal' && afterLoss.pebble === 'recovery' && afterLoss.backend === 'canvas2d', afterLoss);
await shot('landing-desktop-dark-after-context-loss');

// ---------------------------------------------------------------- I. Pebble 40 px sheet
await goto('', '?pebbleSheet=1', { theme: 'dark', width: 1440, height: 900 });
await sleep(500);
const pebbleSheet = await ev(`(() => {
  const tiles = Array.from(document.querySelectorAll('.fl-sheet__row--40 .fl-pebble'));
  const sigs = tiles.map(tile => {
    const c = tile.querySelector('canvas');
    const out = document.createElement('canvas'); out.width = 24; out.height = 24;
    const ctx = out.getContext('2d');
    ctx.drawImage(c, 0, 0, 24, 24);
    const d = ctx.getImageData(0, 0, 24, 24).data;
    return { state: tile.dataset.pebble, px: Array.from(d), hash: Array.from(d).join(',') };
  });
  let minDelta = Infinity; let minPair = null;
  for (let i = 0; i < sigs.length; i++) for (let j = i + 1; j < sigs.length; j++) {
    let delta = 0; const a = sigs[i].px, b = sigs[j].px;
    for (let k = 0; k < a.length; k++) delta += Math.abs(a[k] - b[k]);
    delta = delta / a.length;
    if (delta < minDelta) { minDelta = delta; minPair = [sigs[i].state, sigs[j].state]; }
  }
  return { count: sigs.length, states: sigs.map(s => s.state), unique: new Set(sigs.map(s => s.hash)).size, minDelta: +minDelta.toFixed(2), minPair, size: tiles[0]?.getBoundingClientRect().width };
})()`);
check('Pebble eight states at 40 px are pairwise distinct', pebbleSheet.count === 8 && pebbleSheet.unique === 8 && pebbleSheet.minDelta > 1.5 && pebbleSheet.size === 40, pebbleSheet);
results.metrics.pebble40 = pebbleSheet;
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await ev(`window.scrollTo(0, document.querySelector('[data-testid="pebble-sheet"]').offsetTop - 20)`);
await sleep(300);
await shot('pebble-states-sheet-dark');

// ---------------------------------------------------------------- J. onboarding flow
await goto('onboarding', '', { theme: 'light', width: 1440, height: 900, readySelector: '.fl-onboard' });
await shot('onboarding-desktop-light', true);
const ob0 = await ev(`({ step: document.querySelector('.fl-onboard')?.dataset.onboardStep, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, nextDisabled: document.querySelector('[data-action="next"]')?.disabled })`);
check('onboarding starts idle with Continue disabled', ob0.step === '0' && ob0.pebble === 'idle' && ob0.nextDisabled === true, ob0);
await ev(`document.querySelector('[data-kind="csv.batch"]').click()`);
await sleep(200);
const ob1 = await ev(`({ pebble: document.querySelector('.fl-pebble')?.dataset.pebble, nextDisabled: document.querySelector('[data-action="next"]')?.disabled })`);
check('choosing a kind switches Pebble to explaining and enables Continue', ob1.pebble === 'explaining' && ob1.nextDisabled === false, ob1);
await ev(`document.querySelector('[data-action="next"]').click()`);
await sleep(250);
const ob2 = await ev(`({ step: document.querySelector('.fl-onboard')?.dataset.onboardStep, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, nextDisabled: document.querySelector('[data-action="next"]')?.disabled })`);
check('validate step waits with Pebble waiting', ob2.step === '1' && ob2.pebble === 'waiting' && ob2.nextDisabled === true, ob2);
await ev(`document.querySelector('[data-action="validate"]').click()`);
await sleep(150);
const processing = await ev(`document.querySelector('.fl-pebble')?.dataset.pebble`);
check('validating shows Pebble processing', processing === 'processing', processing);
await sleep(900);
const validated = await ev(`({ checks: document.querySelectorAll('[data-testid="validation-checks"] .fl-check').length, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, nextDisabled: document.querySelector('[data-action="next"]')?.disabled })`);
check('validation completes with five checks and Pebble explaining', validated.checks === 5 && validated.pebble === 'explaining' && validated.nextDisabled === false, validated);
await ev(`document.querySelector('[data-action="next"]').click()`);
await sleep(250);
const review = await ev(`document.querySelector('.fl-pebble')?.dataset.pebble`);
check('review step shows Pebble validating', review === 'validating', review);
await ev(`document.querySelector('[data-action="next"]').click()`);
await sleep(250);
await ev(`document.querySelector('[data-action="start"]').click()`);
await sleep(250);
const started = await ev(`({ step: document.querySelector('.fl-onboard')?.dataset.onboardStep, started: !!document.querySelector('[data-testid="start-state"]'), pebble: document.querySelector('.fl-pebble')?.dataset.pebble })`);
check('start step completes without opening a connection', started.step === '3' && started.started && started.pebble === 'explaining', started);
check('onboarding opened no /api request', !requests.some(u => /\/api(\/|$|\?)/.test(u)), requests.filter(u => /\/api/.test(u)));
await shot('onboarding-desktop-light-started');
await goto('onboarding', '', { theme: 'dark', width: 1440, height: 900, readySelector: '.fl-onboard' });
await shot('onboarding-desktop-dark', true);
await goto('onboarding', '', { theme: 'dark', width: 390, height: 844, readySelector: '.fl-onboard' });
await shot('onboarding-mobile-dark', true);
await goto('onboarding', '', { theme: 'light', width: 390, height: 844, readySelector: '.fl-onboard' });
await shot('onboarding-mobile-light', true);
const obOv = await overflow();
check('onboarding mobile no horizontal overflow', obOv.scrollWidth <= obOv.innerWidth + 1, obOv);

// ---------------------------------------------------------------- K. bundle metrics
const assetDir = path.join(dist, 'assets');
const files = await readdir(assetDir);
const assets = [];
for (const f of files) {
  const s = await stat(path.join(assetDir, f));
  assets.push({ file: f, bytes: s.size });
}
results.metrics.assets = assets;
results.metrics.assetsTotalBytes = assets.reduce((n, a) => n + a.bytes, 0);
results.metrics.consoleErrors = consoleErrors.slice(0, 20);
check('no console errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 5));

results.finishedAt = new Date().toISOString();
results.failures = failures;
await writeFile(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.checks.length - failures}/${results.checks.length} checks passed; shots in ${shotsDir}`);
cleanup();
process.exit(failures ? 1 : 0);
