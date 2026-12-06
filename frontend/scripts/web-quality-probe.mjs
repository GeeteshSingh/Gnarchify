/**
 * DEMO_REPLAY web-quality probe — measures the built dashboard served on loopback.
 *
 * Lighthouse is not installed in this repository (the brief forbids adding a dependency for
 * measurement), so this probe reports the numbers a dependency-free CJK-free toolchain can
 * measure honestly: the initial JS gzip payload (from `vite build`), axe-core accessibility
 * violations (axe-core 4.11.1, already a pinned devDependency), and raw Chrome performance
 * metrics (FCP, LCP, CLS, TBT, DOMContentLoaded, load). These are NOT a Lighthouse score.
 *
 *   node frontend/scripts/web-quality-probe.mjs
 *
 * Requires a Chrome with --remote-debugging-port (CDP_PORT, default 9339) and the built app
 * served at BASE (default http://127.0.0.1:8020).
 */
import { readFile } from 'node:fs/promises';

const base = process.env.BASE || 'http://127.0.0.1:8020';
const cdpPort = process.env.CDP_PORT || '9339';
const wait = ms => new Promise(r => setTimeout(r, ms));

const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
};

const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

// Observers must be installed before the document loads.
const OBSERVER = `
window.__wq = { lcp: 0, cls: 0, tbt: 0, fcp: 0 };
try {
  new PerformanceObserver(l => { for (const e of l.getEntries()) window.__wq.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__wq.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) window.__wq.tbt += Math.max(0, e.duration - 50); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__wq.fcp = e.startTime; }).observe({ type: 'paint', buffered: true });
} catch (e) {}
`;

await c('Page.enable'); await c('Runtime.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVER });

const results = { base, lighthouse: 'tool unavailable', cases: [] };

for (const [viewport, width, height, mobile] of [['desktop', 1440, 900, false], ['mobile', 390, 844, true]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const t0 = Date.now();
  await c('Page.navigate', { url: base });
  await wait(2500);

  const perf = await ev(`(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const paints = Object.fromEntries(performance.getEntriesByType('paint').map(p => [p.name, p.startTime]));
    const ts = performance.getEntriesByType('resource').filter(r => r.initiatorType === 'script');
    return {
      fcp: paints['first-contentful-paint'] ?? window.__wq.fcp ?? null,
      lcp: window.__wq.lcp || null,
      cls: Math.round((window.__wq.cls || 0) * 1000) / 1000,
      tbt: Math.round(window.__wq.tbt || 0),
      domContentLoaded: Math.round(nav.domContentLoadedEventEnd || 0),
      load: Math.round(nav.loadEventEnd || 0),
      scriptRequests: ts.map(r => ({ name: r.name.split('/').pop(), transferSize: r.transferSize, duration: Math.round(r.duration) })),
      navMs: ${Date.now() - t0}
    };
  })()`);

  // Accessibility on the initial (projection) screen.
  await ev(axeSource);
  const axeRun = async () => ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0,3).map(n => n.target) })), passes: r.passes.length, incomplete: r.incomplete.map(v => v.id) }))`, true);
  const axeProjection = await axeRun();

  // Enter the DEMO_REPLAY screen and audit it, light then dark.
  const clicked = await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Historical replay')); if (!b) return false; b.click(); return true; })()`);
  await wait(1200);
  const replay = await ev(`(() => { const t = document.body.innerText; return { notLive: t.includes('HISTORICAL REPLAY') && t.includes('NOT LIVE'), rows: document.querySelectorAll('tbody tr').length, integrity: t.includes('Hash links match') }; })()`);
  await ev(axeSource);
  const axeReplayLight = await axeRun();
  await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.getAttribute('aria-label')||'').startsWith('Theme')); if (b) b.click(); })()`);
  await wait(400);
  await ev(axeSource);
  const axeReplayDark = await axeRun();

  results.cases.push({ viewport, width, height, perf, clicked, replay, axeProjection, axeReplayLight, axeReplayDark });
}

console.log(JSON.stringify(results, null, 2));
ws.close();
