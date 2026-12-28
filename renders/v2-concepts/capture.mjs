/**
 * Headless capture + axe check for the seven V2 concept pages.
 * Usage: node renders/v2-concepts/capture.mjs (needs Chrome on PATH or CHROME env, and
 * frontend/node_modules/axe-core/axe.min.js).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const shots = path.join(here, 'shots');
const PORT = 8399;
const CDP = 9499;
const CHROME = process.env.CHROME || 'google-chrome';
const pages = [
  '01-landing.html', '02-lens.html', '03-onboarding.html', '04-pipeline-lab.html',
  '05-architecture-studio.html', '06-workspace.html', '07-recorded-runs.html'
];
await mkdir(shots, { recursive: true });
const axeSource = await readFile(path.join(repo, 'frontend/node_modules/axe-core/axe.min.js'), 'utf8');

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-concepts-chrome-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(url, tries = 80) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url); if (r.ok) return r; } catch {}
    await sleep(150);
  }
  throw new Error('timeout waiting for ' + url);
}
await waitFor(`http://127.0.0.1:${PORT}/`);
await waitFor(`http://127.0.0.1:${CDP}/json/version`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
};
await c('Page.enable'); await c('Runtime.enable');

const results = [];
for (const page of pages) {
  for (const theme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
      await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/${page}?theme=${theme}` });
      await sleep(700);
      await ev(`document.fonts.ready.then(() => true)`, true);
      await ev(`(() => { if (typeof LiveLensConcept !== 'undefined') return true; return true; })()`);
      await sleep(200);
      const overflow = await ev(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, over: document.documentElement.scrollWidth - window.innerWidth })`);
      await ev(axeSource);
      const axe = await ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, impact: v.impact })) }))`, true);
      const { data } = await c('Page.captureScreenshot', { format: 'png' });
      const name = `${page.replace('.html', '')}-${theme}-${w}`;
      await writeFile(path.join(shots, name + '.png'), Buffer.from(data, 'base64'));
      results.push({ page, theme, width: w, overflow: overflow.over, axe: axe.violations, shot: `shots/${name}.png` });
    }
  }
}
await writeFile(path.join(here, 'capture-result.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results.map(r => ({ page: r.page, theme: r.theme, width: r.width, overflow: r.overflow, violations: r.axe.length })), null, 1));
const bad = results.filter(r => r.overflow > 0 || r.axe.length);
cleanup();
process.exit(bad.length ? 1 : 0);
