// Short interaction recording of the Flume Phase 2C Engineering Workspace: drives the real built app in
// headless Chrome and records the screen through CDP screencast, then encodes with ffmpeg.
// Usage: node frontend/scripts/phase2c-record.mjs  (after npm run build)
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outMp4 = path.join(root, 'renders/v2-phase2c/interaction.mp4');
const CHROME = process.env.CHROME || 'google-chrome';
const FFMPEG = process.env.FFMPEG || path.join(os.homedir(), 'tools/ffmpeg/ffmpeg-7.0.2-amd64-static/ffmpeg');
const PORT = Number(process.env.PHASE2C_REC_PORT || 8496);
const CDP = Number(process.env.PHASE2C_REC_CDP || 9639);
const framesDir = path.join(os.homedir(), '.capy/work/gnar83-record-frames');
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
await mkdir(path.dirname(outMp4), { recursive: true });

import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
const API_PORT = Number(process.env.PHASE2C_API_PORT || 8137);
const ARTIFACTS = path.join(root, 'evidence/demo_replay_usgs_verified_2026-12-06');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname.startsWith('/api/')) {
    fetch(`http://127.0.0.1:${API_PORT}/${url.pathname.slice(5)}${url.search}`, { method: req.method, headers: { Accept: 'application/json' }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : '' })
      .then(async r => { const body = Buffer.from(await r.arrayBuffer()); res.writeHead(r.status, { 'Content-Type': 'application/json' }); res.end(body); })
      .catch(e => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ detail: String(e) })); });
    return;
  }
  if (['/demo.json', '/manifest.json', '/pipeline_run.json'].includes(url.pathname)) {
    const file = path.join(ARTIFACTS, url.pathname.slice(1));
    if (existsSync(file)) { res.writeHead(200, { 'Content-Type': 'application/json' }); createReadStream(file).pipe(res); return; }
    res.writeHead(404); res.end('not found'); return;
  }
  const rel = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.join(dist, decodeURIComponent(rel));
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1');
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2c-rec-${process.pid}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitHttp(url, tries = 100) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await sleep(150); } throw new Error('timeout ' + url); }
await waitHttp(`http://127.0.0.1:${PORT}/`);
await waitHttp(`http://127.0.0.1:${CDP}/json`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));

let id = 0; const pending = new Map(); let frameIdx = 0; const frames = []; let recording = false;
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.message));
    else p.resolve(m.result);
    return;
  }
  if (m.method === 'Page.screencastFrame') {
    const { data, metadata, sessionId } = m.params;
    if (recording) {
      const fname = `f_${String(frameIdx).padStart(5, '0')}.jpg`;
      frames.push({ file: fname, t: metadata.timestamp });
      frameIdx += 1;
      writeFile(path.join(framesDir, fname), Buffer.from(data, 'base64')).catch(() => {});
    }
    c('Page.screencastFrameAck', { sessionId }).catch(() => {});
  }
});
const ev = async expr => {
  const r = await c('Runtime.evaluate', { expression: expr, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
};
await c('Page.enable'); await c('Runtime.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });
const viewport = (w, h) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
const base = `http://127.0.0.1:${PORT}/`;
const t0 = Date.now();
const marks = [];
const mark = label => { marks.push({ label, at: +((Date.now() - t0) / 1000).toFixed(1), frames: frames.length }); console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${label} · ${frames.length} frames`); };



// ---- desktop workspace (light): overview, window, rail views, theme
await viewport(1440, 900);
await c('Page.navigate', { url: base });
await sleep(1200);
await ev(`localStorage.setItem('livelens.theme','light')`);
await c('Page.navigate', { url: base + '?_=1#ws' });
await sleep(3000);
await c('Page.startScreencast', { format: 'jpeg', quality: 86, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
recording = true;
await sleep(3200);
mark('workspace overview with the local runtime');
await ev(`document.querySelector('.fl-ws__windowbtn[data-window-opt="60"]').click()`);
await sleep(2400);
mark('window switches to 60 minutes');
await ev(`document.querySelector('.fl-ws__rail a[data-view="sources"]').click()`);
await sleep(2400);
mark('sources from the local API');
await ev(`document.querySelector('.fl-ws__rail a[data-view="quarantine"]').click()`);
await sleep(2400);
mark('quarantine evidence');
await ev(`document.querySelector('.fl-ws__rail a[data-view="alerts"]').click()`);
await sleep(2400);
mark('anomaly evidence');
await ev(`document.querySelector('.fl-ws__rail a[data-view="runs"]').click()`);
await sleep(2400);
mark('recorded run (no API)');
await ev(`document.querySelector('.fl-ws__rail a[data-view="overview"]').click()`);
await sleep(2000);
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(2400);
mark('workspace in the dark theme');

// ---- mobile workspace
await viewport(390, 844);
await c('Page.navigate', { url: base + '?_=2#ws' });
await sleep(3000);
mark('workspace on mobile');
await ev(`document.querySelector('.fl-ws__windowbtn[data-window-opt="15"]').click()`);
await sleep(2000);
mark('window back to 15 minutes');
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(2000);
mark('mobile light theme');

recording = false;
await sleep(300);
await c('Page.stopScreencast').catch(() => {});
console.log('frames', frames.length);
if (frames.length < 20) { console.error('not enough frames'); cleanup(); process.exit(1); }
let list = '';
for (let i = 0; i < frames.length; i++) {
  const dur = Math.max(0.01, i < frames.length - 1 ? frames[i + 1].t - frames[i].t : 0.08);
  list += `file '${path.join(framesDir, frames[i].file)}'\nduration ${dur.toFixed(4)}\n`;
}
list += `file '${path.join(framesDir, frames[frames.length - 1].file)}'\n`;
const listPath = path.join(framesDir, 'list.txt');
await writeFile(listPath, list);
console.log('encoding', frames.length, 'frames over', (frames[frames.length - 1].t - frames[0].t).toFixed(1), 's');
const ff = spawn(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fps=15,scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '25', '-movflags', '+faststart', outMp4], { stdio: 'inherit' });
await new Promise(r => ff.on('exit', r));
await writeFile(path.join(root, 'renders/v2-phase2c/interaction-marks.json'), JSON.stringify(marks, null, 2));
console.log('wrote', outMp4);
cleanup();
process.exit(0);
