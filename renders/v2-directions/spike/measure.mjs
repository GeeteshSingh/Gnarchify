/* Measures the lazy companion spike: bytes, first-frame time, throttled first frame, no-WebGL fallback.
 * Usage: node renders/v2-directions/spike/measure.mjs (Chrome at CHROME or playwright cache). */
import { writeFile, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8398;
const CDP = 9498;
const CHROME = process.env.CHROME || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(150);
  }
  throw new Error('timeout waiting for ' + url);
}

async function bytes(file) {
  const raw = readFileSync(path.join(here, file));
  return { raw: raw.length, gzip: gzipSync(raw, { level: 9 }).length };
}

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', path.resolve(here, '..')], { stdio: 'ignore' });
await waitFor(`http://127.0.0.1:${PORT}/`);

async function run(extraArgs = [], urlPath = 'spike/index.html?kind=canvas2d', throttle = null, label = 'run') {
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${CDP}`,
    `--user-data-dir=/tmp/ll-spike-${label}-${process.pid}`, ...extraArgs, 'about:blank'], { stdio: 'ignore' });
  try {
    await waitFor(`http://127.0.0.1:${CDP}/json/version`);
    const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
    const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    let id = 0; const pending = new Map();
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
    const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
    const ev = async (expression, awaitPromise = false) => {
      const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'eval failed');
      return r.result.value;
    };
    await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
    await c('Network.setCacheDisabled', { cacheDisabled: true });
    if (throttle) await c('Network.emulateNetworkConditions', { offline: false, latency: throttle.latency, downloadThroughput: throttle.download, uploadThroughput: throttle.upload });
    await c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const t0 = Date.now();
    await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/${urlPath}` });
    let spike = null;
    for (let i = 0; i < 100; i++) {
      spike = await ev('window.__spike || null');
      if (spike) break;
      await sleep(50);
    }
    const nav = await ev('({paint: performance.getEntriesByType("paint").map(p=>[p.name, Math.round(p.startTime)]), nav: Math.round(performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd||0)})');
    const fallback = await ev('({hidden: document.getElementById("fallback").hidden, mode: document.documentElement.dataset.fallback||null})');
    ws.close();
    return { label, spike, wallMs: Date.now() - t0, nav, fallback };
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(120);
  }
}

try {
  const files = {};
  for (const f of ['index.html', 'companion-canvas.js', 'companion-webgl.js']) files[f] = await bytes(f);
  const results = {
    measuredAt: new Date().toISOString(),
    chrome: CHROME,
    bytes: files,
    runs: [],
  };
  results.runs.push(await run([], 'spike/index.html?kind=canvas2d', null, 'c2d-warm'));
  results.runs.push(await run([], 'spike/index.html?kind=canvas2d', null, 'c2d-2'));
  results.runs.push(await run([], 'spike/index.html?kind=canvas2d', { latency: 150, download: 200000, upload: 100000 }, 'c2d-4g'));
  results.runs.push(await run(['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'], 'spike/index.html?kind=webgl', null, 'gl-warm'));
  results.runs.push(await run(['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'], 'spike/index.html?kind=webgl', { latency: 150, download: 200000, upload: 100000 }, 'gl-4g'));
  results.runs.push(await run(['--disable-webgl', '--disable-webgl2'], 'spike/index.html?kind=webgl', null, 'gl-off'));
  await writeFile(path.join(here, 'measure-result.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ bytes: files, runs: results.runs.map((r) => ({ label: r.label, spike: r.spike, fallback: r.fallback })) }, null, 1));
} finally {
  server.kill();
}
