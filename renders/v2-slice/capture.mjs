/**
 * Capture + accessibility + overflow + geometry + robustness harness for the Flume slice.
 * Usage: node renders/v2-slice/capture.mjs
 * Needs: google-chrome (or CHROME env), axe-core (AXE env or ~/.capy/work/gnar82-tools), python3 + Pillow.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, 'shots');
const PORT = 8422;
const CDP = 9522;
const CHROME = process.env.CHROME || 'google-chrome';
const AXE = process.env.AXE || path.join(process.env.HOME, '.capy/work/gnar82-tools/node_modules/axe-core/axe.min.js');

// name, url, canvas selector whose painted pixels the harness verifies, min non-background fraction
const CASES = [
  { name: 'landing', url: 'landing.html?lens=expanded', region: '#flume', min: 0.012, flume: true },
  { name: 'landing-failure', url: 'landing.html?scenario=source-failure&step=4&select=0&lens=expanded', region: '#flume', min: 0.012, flume: true },
  { name: 'landing-nogl', url: 'landing.html?nogl=1&lens=collapsed', region: '#flume', min: 0.012, flume: true },
  { name: 'pipeline', url: 'pipeline.html?scenario=normal&step=6&lens=expanded', region: '#flume', min: 0.012, flume: true },
  { name: 'pipeline-failure', url: 'pipeline.html?scenario=source-failure&step=4&lens=expanded', region: '#flume', min: 0.012, flume: true },
  { name: 'pipeline-nogl', url: 'pipeline.html?nogl=1&scenario=quarantine&step=1&lens=collapsed', region: '#flume', min: 0.012, flume: true },
  { name: 'onboarding', url: 'onboarding.html?step=1&kind=wikimedia.recentchange&validated=1&lens=expanded' },
  { name: 'workspace', url: 'workspace.html?lens=expanded' },
  { name: 'lens', url: 'lens.html?state=explaining&lens=collapsed', region: '#orbBig', min: 0.05 },
  { name: 'lens-nogl', url: 'lens.html?nogl=1&state=failure&lens=collapsed', region: '#orbBig, .lens-stage svg', min: 0.05 },
  { name: 'lens-sheet', url: 'lens-sheet.html?lens=collapsed', region: '.sheet-card .sc-face', min: 0.02 },
  { name: 'compare', url: 'compare.html?lens=collapsed' },
  { name: 'index', url: 'index.html?lens=collapsed' },
];
const VIEWPORTS = [[1440, 900], [768, 1024], [390, 844]];

await mkdir(shots, { recursive: true });
const axeSource = await readFile(AXE, 'utf8');

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-slice-chrome-${process.pid}`, 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(150);
  }
  throw new Error('timeout waiting for ' + url);
}
await waitFor(`http://127.0.0.1:${PORT}/landing.html`);
await waitFor(`http://127.0.0.1:${CDP}/json/version`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const consoleErrors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map((a) => a.value || a.description).join(' '));
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
};
await c('Page.enable'); await c('Runtime.enable');
const base = `http://127.0.0.1:${PORT}/`;
const urlWith = (q, theme) => `${base}${q}${q.includes('?') ? '&' : '?'}theme=${theme}`;
async function load(q, theme, w, h, wait = 1300) {
  await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
  await c('Page.navigate', { url: urlWith(q, theme) });
  await sleep(wait);
  try { await ev(`document.fonts.ready.then(() => true)`, true); } catch {}
  await sleep(250);
  // deterministic captures: finish any entrance transition before axe and screenshots
  try { await ev(`(() => { if (document.getElementById('cap-still')) return true; const s = document.createElement('style'); s.id = 'cap-still'; s.textContent = '*,*::before,*::after{animation-duration:0.001ms !important;transition-duration:0.001ms !important;}'; document.head.appendChild(s); return true; })()`); } catch {}
  await sleep(60);
}
function regionCheck(png, rect) {
  try {
    const out = execFileSync('python3', [path.join(here, 'check-region.py'), png, String(Math.round(rect.x)), String(Math.round(rect.y)), String(Math.round(rect.width)), String(Math.round(rect.height))], { encoding: 'utf8' });
    return JSON.parse(out.trim() || '{}');
  } catch (e) { return { nonbg: 0, error: String(e.message || e) }; }
}

// ---------------- 1. matrix captures ----------------
const results = [];
for (const kase of CASES) {
  for (const theme of ['light', 'dark']) {
    for (const [w, h] of VIEWPORTS) {
      let q = kase.url;
      if (w < 500) q = q.replace('lens=expanded', 'lens=collapsed');
      const before = consoleErrors.length;
      await load(q, theme, w, h);
      const overflow = await ev(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, over: document.documentElement.scrollWidth - window.innerWidth })`);
      await ev(axeSource);
      const axe = await ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, impact: v.impact, target: v.nodes[0] && v.nodes[0].target })) }))`, true);
      const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      const name = `${kase.name}-${theme}-${w}`;
      const png = path.join(shots, name + '.png');
      await writeFile(png, Buffer.from(data, 'base64'));
      let paint = null;
      if (kase.region) {
        const rect = await ev(`(() => { const el = document.querySelector(${JSON.stringify(kase.region)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height }; })()`);
        if (rect) {
          const rc = regionCheck(png, rect);
          paint = { region: kase.region, nonbg: rc.nonbg, colors: rc.colors || 0, min: kase.min, ok: (rc.nonbg || 0) >= kase.min };
        } else paint = { region: kase.region, ok: false, nonbg: 0, note: 'region not found' };
      }
      results.push({ name: kase.name, theme, width: w, height: h, overflow: overflow.over, axe: axe.violations, paint, errors: consoleErrors.slice(before), shot: `shots/${name}.png` });
      console.log(`${name}: overflow=${overflow.over} axe=${axe.violations.length} paint=${paint ? paint.nonbg : 'n/a'}${paint && !paint.ok ? ' PAINT-FAIL' : ''} errors=${consoleErrors.length - before}`);
    }
  }
}

// ---------------- 2. robustness checks (landing, desktop) ----------------
const robust = [];
const check = (name, ok, detail) => { robust.push({ name, ok: !!ok, detail }); console.log(`robust ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + JSON.stringify(detail) : ''}`); };

for (const theme of ['light', 'dark']) {
  await load('landing.html?lens=collapsed', theme, 1440, 900);
  // (a) playback changes pixels
  const s1 = await ev(`window.__flume.sampleSignature()`);
  await sleep(500);
  const s2 = await ev(`window.__flume.sampleSignature()`);
  check(`playback-changes-pixels-${theme}`, s1 !== s2 && s1 !== 0, { s1, s2, backend: await ev(`window.__flume.backend`) });

  // (b) repeated theme switching keeps the scene painted
  let coverages = [];
  for (let i = 0; i < 4; i++) {
    await ev(`document.querySelector('[data-theme-toggle]').click()`);
    await sleep(350);
    coverages.push(+(await ev(`window.__flume.sampleCoverage()`)).toFixed(3));
  }
  check(`theme-toggle-x4-${theme}`, coverages.every((v) => v > 0.012), { coverages, themeNow: await ev(`document.documentElement.dataset.theme`) });
  // restore the requested theme
  if ((await ev(`document.documentElement.dataset.theme`)) !== theme) { await ev(`document.querySelector('[data-theme-toggle]').click()`); await sleep(250); }

  // (c) window resize keeps the scene painted
  await c('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 1, mobile: false });
  await sleep(400);
  const covResize = await ev(`(() => { window.dispatchEvent(new Event('resize')); return new Promise(r => setTimeout(() => r(window.__flume.sampleCoverage()), 350)); })()`, true);
  check(`resize-keeps-scene-${theme}`, covResize > 0.012, { covResize: +covResize.toFixed(3) });
  await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(300);

  // (d) real context loss falls back to Canvas 2D and keeps scenario state
  await load('landing.html?scenario=source-failure&step=4&lens=collapsed', theme, 1440, 900);
  const beforeCounts = await ev(`JSON.stringify([...document.querySelectorAll('.station-btn .scount')].map(e => e.textContent))`);
  const lost = await ev(`(() => { const gl = window.__flume.gl; if (!gl) return 'no-gl'; const ext = gl.getExtension('WEBGL_lose_context'); if (!ext) return 'no-ext'; ext.loseContext(); return 'lost'; })()`);
  await sleep(500);
  const backendAfter = await ev(`window.__flume.backend`);
  const covAfter = await ev(`window.__flume.sampleCoverage()`);
  const afterCounts = await ev(`JSON.stringify([...document.querySelectorAll('.station-btn .scount')].map(e => e.textContent))`);
  const sig1 = await ev(`window.__flume.sampleSignature()`);
  await sleep(450);
  const sig2 = await ev(`window.__flume.sampleSignature()`);
  check(`context-loss-fallback-${theme}`, lost === 'lost' && backendAfter === '2d' && covAfter > 0.012, { lost, backendAfter, covAfter: +covAfter.toFixed(3) });
  check(`context-loss-keeps-state-${theme}`, beforeCounts === afterCounts && sig1 !== sig2, { beforeCounts, afterCounts, changes: sig1 !== sig2 });
  // restore attempt must not break the fallback
  await ev(`(() => { try { const c = window.__flume; if (c.ctx) return '2d'; } catch (e) {} return 'ok'; })()`);
  await sleep(200);
  const covSteady = await ev(`window.__flume.sampleCoverage()`);
  check(`fallback-stays-painted-${theme}`, covSteady > 0.012, { covSteady: +covSteady.toFixed(3) });

  // (e) client-side navigation from the landing link to the pipeline lab
  await load('landing.html?lens=collapsed', theme, 1440, 900);
  await ev(`document.querySelector('.hero-actions a[href="./pipeline.html"]').click()`);
  await sleep(1700);
  try { await ev(`document.fonts.ready.then(() => true)`, true); } catch {}
  await sleep(300);
  const navOk = await ev(`location.pathname.endsWith('/pipeline.html') && !!window.__flume && window.__flume.sampleCoverage() > 0.012`);
  check(`client-nav-to-pipeline-${theme}`, navOk, { path: await ev(`location.pathname`) });
}

// ---------------- summary ----------------
const paintFails = results.filter((r) => r.paint && !r.paint.ok);
const bad = results.filter((r) => r.overflow > 0 || r.axe.length || r.errors.length) .concat(paintFails);
const robustFails = robust.filter((r) => !r.ok);
await writeFile(path.join(here, 'capture-result.json'), JSON.stringify({ captures: results, robustness: robust, summary: { captures: results.length, findings: bad.length, robustnessFails: robustFails.length } }, null, 2));
console.log(`\n${results.length} captures · ${bad.length} with findings · robustness ${robust.filter((r) => r.ok).length}/${robust.length} pass`);
if (bad.length) console.log(JSON.stringify(bad.map((b) => ({ name: b.name, theme: b.theme, width: b.width, overflow: b.overflow, axe: b.axe, paint: b.paint, errors: b.errors })), null, 1));
cleanup();
process.exit(bad.length || robustFails.length ? 1 : 0);
