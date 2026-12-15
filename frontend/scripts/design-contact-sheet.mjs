#!/usr/bin/env node
/**
 * Design contact sheet (GNAR-59): capture every main route at one viewport, zoom and theme,
 * then compose a single labelled PNG so header height, logo, gutters, button heights, icon
 * size, type hierarchy, panel padding and sidebar coverage can be compared side by side.
 *
 *   LIVELENS_FRONTEND_PORT=5299 CDP_PORT=9451 \
 *     node scripts/design-contact-sheet.mjs --theme light --width 1440 --height 900 \
 *     --out evidence/design-consistency/contact-light-1440.png
 *
 * Point it at a preview with *no* API for the workspace local-setup screen.
 */
import { writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const port = process.env.LIVELENS_FRONTEND_PORT || '5299';
const cdp = process.env.CDP_PORT || process.env.CHROME_DEVTOOLS || '9451';
const base = `http://127.0.0.1:${port}`;
const theme = arg('theme', 'light');
const width = Number(arg('width', '1440'));
const height = Number(arg('height', '900'));
const out = path.resolve(arg('out', `contact-${theme}-${width}.png`));

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => socket.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
socket.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => (await c('Runtime.evaluate', { expression, returnByValue: true })).result.value;
const wait = ms => new Promise(r => setTimeout(r, ms));

await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });

const ROUTES = [
  ['Landing', ''],
  ['Playground', '#playground'],
  ['Architecture checker', '#playground/architecture'],
  ['Replay', '#replay'],
  ['Workspace — local setup', '#home'],
];

const shots = [];
let workspaceText = '';
for (const [label, hash] of ROUTES) {
  await c('Page.navigate', { url: `${base}/${hash}` });
  await wait(900);
  // Force the theme through the app's own persisted preference, then reload so the header and
  // page paint in that theme (the CSS honours [data-theme]; prefers-color-scheme is not enough).
  await ev(`localStorage.setItem('livelens.theme', ${JSON.stringify(theme)})`);
  await c('Page.reload');
  await wait(1500);
  const applied = await ev(`document.documentElement.dataset.theme || 'system'`);
  if (applied !== theme) throw new Error(`theme ${theme} not applied (got ${applied}) on ${label}`);
  if (hash === '#home') workspaceText = await ev(`document.querySelector('pre.runtime-cmd')?.textContent || ''`);
  const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  shots.push({ label, data });
}
if (!/\.venv\/bin\/pip install/.test(workspaceText) || /capy\/work|\/home\//.test(workspaceText)) {
  throw new Error('workspace local-setup commands are not the portable ones: ' + JSON.stringify(workspaceText));
}

const cols = width >= 700 ? 2 : 1;
const thumbW = 720;
const scale = thumbW / width;
const thumbH = Math.round(height * scale);
const cells = shots.map(s => `
  <figure>
    <figcaption>${s.label} <span class="dim">${width}×${height} · ${theme}</span></figcaption>
    <img src="data:image/png;base64,${s.data}" style="width:${thumbW}px;height:${thumbH}px">
  </figure>`).join('');
const gap = 20;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;background:#111;font:13px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#eee}
  h1{font-size:16px;margin:18px 22px 6px}
  .grid{display:grid;grid-template-columns:repeat(${cols},${thumbW}px);gap:${gap}px;padding:10px 22px 26px;width:max-content}
  figure{margin:0;background:#1c1c1e;border:1px solid #333;border-radius:8px;overflow:hidden}
  figcaption{padding:8px 10px;font-weight:600}
  .dim{color:#8a8a92;font-weight:400}
  img{display:block}
</style></head><body>
<h1>LiveLens design contact sheet</h1>
<div class="grid">${cells}</div></body></html>`;

const pageW = cols * thumbW + (cols - 1) * gap + 44;
const pageH = Math.ceil(shots.length / cols) * (thumbH + 34) + 70;
await c('Emulation.setDeviceMetricsOverride', { width: pageW, height: pageH, deviceScaleFactor: 1, mobile: false });
const htmlPath = `/tmp/g59-contact-${theme}-${width}.html`;
await writeFile(htmlPath, html);
await c('Page.navigate', { url: `file://${htmlPath}` });
await wait(1200);
const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
await writeFile(out, Buffer.from(data, 'base64'));
console.log(JSON.stringify({ out, theme, width, height, routes: ROUTES.map(r => r[0]), workspaceCmd: workspaceText.replace(/\s+/g, ' ') }));
socket.close();
