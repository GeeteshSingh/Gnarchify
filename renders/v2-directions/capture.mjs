/* Headless capture + axe check for the three Data in Motion directions and the gallery.
 * Usage: node renders/v2-directions/capture.mjs
 * Requires Chrome (CHROME env or playwright cache) and axe-core (AXE env or work/lighthouse node_modules). */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8397;
const CDP = 9497;
const CHROME = process.env.CHROME || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const AXE = process.env.AXE || `${process.env.HOME}/.capy/work/lighthouse/node_modules/axe-core/axe.min.js`;
const shotsRoot = path.join(here, 'shots');
await mkdir(shotsRoot, { recursive: true });

const dirs = ['tidal', 'prism', 'transit'];
const pages = ['landing', 'lens', 'pipeline-lab', 'architecture', 'index'];
const tasks = [];
for (const d of dirs) {
  await mkdir(path.join(here, d, 'shots'), { recursive: true });
  for (const p of pages) tasks.push({ dir: d, page: p, url: `${d}/${p}.html`, out: `${d}/shots/${d}-${p}` });
}
tasks.push({ dir: '', page: 'index', url: 'index.html', out: 'shots/gallery' });

const axeSource = await readFile(AXE, 'utf8');
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${CDP}`,
  `--user-data-dir=/tmp/v2-directions-chrome-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(url, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(150);
  }
  throw new Error('timeout waiting for ' + url);
}
await waitFor(`http://127.0.0.1:${PORT}/`);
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
await c('Page.enable'); await c('Runtime.enable');

const results = [];
for (const task of tasks) {
  for (const theme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
      await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/${task.url}?theme=${theme}` });
      await sleep(650);
      await ev('document.fonts.ready.then(() => true)', true);
      await sleep(250);
      const overflow = await ev('({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, over: document.documentElement.scrollWidth - window.innerWidth })');
      await ev(axeSource);
      const axe = await ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, impact: v.impact, targets: v.nodes.slice(0,3).map(n => n.target.join(' ')) })) }))`, true);
      const { data } = await c('Page.captureScreenshot', { format: 'png' });
      const name = `${task.out}-${theme}-${w}.png`;
      await writeFile(path.join(here, name), Buffer.from(data, 'base64'));
      results.push({ dir: task.dir, page: task.page, theme, width: w, height: h, overflow: overflow.over, axe: axe.violations, shot: name });
      console.log(`${name} overflow=${overflow.over} axe=${axe.violations.length}`);
    }
  }
}
await writeFile(path.join(here, 'capture-result.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.overflow > 0 || r.axe.length);
console.log(`Captured ${results.length} shots; ${bad.length} pages failed overflow/axe.`);
if (bad.length) console.log(JSON.stringify(bad.map((r) => ({ page: r.shot, overflow: r.overflow, axe: r.axe })), null, 1));
cleanup();
process.exit(bad.length ? 1 : 0);
