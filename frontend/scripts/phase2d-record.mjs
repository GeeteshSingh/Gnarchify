// End-to-end Phase 2D recording: landing -> pipeline laboratory (scenario, failure, recovery) ->
// onboarding -> engineering workspace against the live local runtime. Drives the built app in
// headless Chrome and records the screen through CDP screencast, then encodes with ffmpeg.
// Usage: node frontend/scripts/phase2d-record.mjs  (after npm run build; API on PHASE2D_API_PORT)
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outMp4 = path.join(root, 'renders/v2-phase2d/interaction.mp4');
const CHROME = process.env.CHROME || 'google-chrome';
const FFMPEG = process.env.FFMPEG || path.join(os.homedir(), 'tools/ffmpeg/ffmpeg-7.0.2-amd64-static/ffmpeg');
const PORT = Number(process.env.PHASE2D_REC_PORT || 8497);
const CDP = Number(process.env.PHASE2D_REC_CDP || 9641);
const API_PORT = Number(process.env.PHASE2D_API_PORT || 8151);
const ARTIFACTS = path.join(root, 'evidence/demo_replay_usgs_verified_2026-12-06');
const framesDir = path.join(os.homedir(), '.capy/work/gnar83-record-frames-2d');
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
await mkdir(path.dirname(outMp4), { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname.startsWith('/api/')) {
    fetch(`http://127.0.0.1:${API_PORT}/${url.pathname.slice(5)}${url.search}`, { method: req.method, headers: { Accept: 'application/json' } })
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
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2d-rec-${process.pid}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.close(); } catch {} };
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
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('livelens.theme','light');}catch(e){}` });
const viewport = (w, h) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
const base = `http://127.0.0.1:${PORT}/`;
const t0 = Date.now();
const marks = [];
const mark = label => { marks.push({ label, at: +((Date.now() - t0) / 1000).toFixed(1), frames: frames.length }); console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${label} · ${frames.length} frames`); };
const click = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ' + ${JSON.stringify(selector)}); el.click(); return true; })()`);

// ---- 1. landing, desktop, light
await viewport(1440, 900);
await c('Page.navigate', { url: base + '?_=1#landing' });
await sleep(2600);
await c('Page.startScreencast', { format: 'jpeg', quality: 86, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
recording = true;
await sleep(3000);
mark('landing — the pipeline is the viewport (light)');
await ev(`(() => { const b = [...document.querySelectorAll('[data-scenario]')].find(el => /backpressure/i.test(el.textContent || '') || /backpressure/i.test(el.getAttribute('data-scenario') || '')); if (b) b.click(); return !!b; })()`);
await sleep(2600);
mark('landing scenario: backpressure');
await ev(`(() => { const b = [...document.querySelectorAll('[data-scenario]')].find(el => /source-failure|failure/i.test(el.textContent || '') || /source-failure/i.test(el.getAttribute('data-scenario') || '')); if (b) b.click(); return !!b; })()`);
await sleep(2600);
mark('landing scenario: source failure');
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(2600);
mark('landing in the dark theme');

// ---- 2. pipeline laboratory
await c('Page.navigate', { url: base + '?_=2#lab' });
await sleep(3000);
mark('pipeline laboratory');
await click('.fl-lab__scenarios [data-scenario="quarantine"]');
await sleep(2200);
mark('laboratory scenario: quarantine');
await ev(`(() => { const b = document.querySelector('.fl-lab__record[data-outcome="quarantined"]'); if (b) b.click(); return !!b; })()`);
await sleep(2200);
mark('record explanation — quarantined');
await click('.fl-lab__scenarios [data-scenario="source-failure"]');
await sleep(2000);
mark('laboratory scenario: source failure');
await ev(`(() => { const b = document.querySelector('.fl-lab__nav [data-nav="recovery"]'); if (b) b.click(); return !!b; })()`);
await sleep(2200);
mark('laboratory: recovery');
await click('.fl-lab__scenarios [data-scenario="normal"]');
await sleep(1800);
await click('[data-testid="flume-theme-toggle"]');
await sleep(2200);
mark('laboratory in the light theme');
await click('.fl-lab__scenarios [data-scenario="normal"]');
await sleep(1500);

// ---- 3. onboarding
await c('Page.navigate', { url: base + '?_=3#onboarding' });
await sleep(2600);
mark('onboarding — source');
await click('[data-action="next"]');
await sleep(2000);
mark('onboarding — validate');
await click('[data-action="next"]');
await sleep(2000);
mark('onboarding — review');
await click('[data-action="next"]');
await sleep(2000);
mark('onboarding — start');

// ---- 4. engineering workspace against the live runtime
await c('Page.navigate', { url: base + '?_=4#ws' });
await sleep(3200);
mark('workspace overview — live runtime readings');
await click('.fl-ws__windowbtn[data-window-opt="60"]');
await sleep(2200);
mark('window switches to 60 minutes');
await click('.fl-ws__rail a[data-view="sources"]');
await sleep(2400);
mark('sources from the local runtime');
await click('.fl-ws__rail a[data-view="explore"]');
await sleep(2400);
mark('records and fields — Bronze / Silver / Gold');
await click('.fl-ws__rail a[data-view="quarantine"]');
await sleep(2200);
mark('quarantine evidence');
await click('.fl-ws__rail a[data-view="alerts"]');
await sleep(2200);
mark('anomaly evidence');
await click('.fl-ws__rail a[data-view="runs"]');
await sleep(2400);
mark('recorded run — no API calls');
await click('.fl-ws__rail a[data-view="overview"]');
await sleep(2000);
await click('[data-testid="flume-theme-toggle"]');
await sleep(2400);
mark('workspace in the dark theme');

// ---- 5. mobile landing
await viewport(390, 844);
await c('Page.navigate', { url: base + '?_=5#landing' });
await sleep(2600);
mark('landing on mobile');
await ev(`(() => { const t = document.querySelector('.fl-mtab'); if (t) t.click(); return true; })()`);
await sleep(2000);
mark('mobile stage selector');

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
await writeFile(path.join(root, 'renders/v2-phase2d/interaction-marks.json'), JSON.stringify(marks, null, 2));
console.log('wrote', outMp4);
cleanup();
process.exit(0);
