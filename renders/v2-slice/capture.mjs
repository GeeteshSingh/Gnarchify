/**
 * Capture + accessibility + overflow harness for the Flume vertical slice.
 * Usage: node renders/v2-slice/capture.mjs
 * Needs: google-chrome (or CHROME env), axe-core (AXE env or ../gnar82-tools path).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const shots = path.join(here, 'shots');
const PORT = 8422;
const CDP = 9522;
const CHROME = process.env.CHROME || 'google-chrome';
const AXE = process.env.AXE || path.join(process.env.HOME, '.capy/work/gnar82-tools/node_modules/axe-core/axe.min.js');

// name, url (query), optional name suffix
const CASES = [
  { name: 'landing', url: 'landing.html?lens=expanded' },
  { name: 'landing-failure', url: 'landing.html?scenario=source-failure&step=4&select=0&lens=expanded' },
  { name: 'pipeline', url: 'pipeline.html?scenario=normal&step=6&lens=expanded' },
  { name: 'pipeline-failure', url: 'pipeline.html?scenario=source-failure&step=4&lens=expanded' },
  { name: 'onboarding', url: 'onboarding.html?step=1&kind=wikimedia.recentchange&validated=1&lens=expanded' },
  { name: 'workspace', url: 'workspace.html?lens=expanded' },
  { name: 'lens', url: 'lens.html?state=explaining&lens=collapsed' },
  { name: 'compare', url: 'compare.html?lens=collapsed' },
  { name: 'index', url: 'index.html?lens=collapsed' },
];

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

const results = [];
for (const kase of CASES) {
  for (const theme of ['light', 'dark']) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
      const url = `http://127.0.0.1:${PORT}/${kase.url}${kase.url.includes('?') ? '&' : '?'}theme=${theme}`;
      const before = consoleErrors.length;
      await c('Page.navigate', { url });
      await sleep(900);
      try { await ev(`document.fonts.ready.then(() => true)`, true); } catch {}
      await sleep(500);
      const overflow = await ev(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, over: document.documentElement.scrollWidth - window.innerWidth })`);
      await ev(axeSource);
      const axe = await ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, nodes: v.nodes.length, impact: v.impact, target: v.nodes[0] && v.nodes[0].target })) }))`, true);
      const { data } = await c('Page.captureScreenshot', { format: 'png' });
      const name = `${kase.name}-${theme}-${w}`;
      await writeFile(path.join(shots, name + '.png'), Buffer.from(data, 'base64'));
      results.push({ name: kase.name, theme, width: w, height: h, overflow: overflow.over, axe: axe.violations, errors: consoleErrors.slice(before), shot: `shots/${name}.png` });
      console.log(`${name}: overflow=${overflow.over} axe=${axe.violations.length} errors=${consoleErrors.length - before}`);
    }
  }
}
await writeFile(path.join(here, 'capture-result.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.overflow > 0 || r.axe.length || r.errors.length);
console.log(`\n${results.length} captures · ${bad.length} with findings`);
if (bad.length) console.log(JSON.stringify(bad.map((b) => ({ name: b.name, theme: b.theme, width: b.width, overflow: b.overflow, axe: b.axe, errors: b.errors })), null, 1));
cleanup();
process.exit(bad.length ? 1 : 0);
