// Continuous recording of the Flume slice: drives the real pages in headless Chrome and
// records every frame through CDP screencast, then encodes with ffmpeg.
// Usage: node renders/v2-slice/record.mjs
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME || 'google-chrome';
const FFMPEG = process.env.FFMPEG || path.join(os.homedir(), 'tools/ffmpeg/ffmpeg-7.0.2-amd64-static/ffmpeg');
const PORT = 8424;
const CDP = 9524;
const framesDir = path.join(os.homedir(), '.capy/work/gnar82-record-frames');
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });

const TOUR = [
  { url: 'landing.html?theme=light&lens=expanded', hold: 6000 },
  { url: 'landing.html?scenario=backlog&step=3&theme=dark&lens=expanded', hold: 5000 },
  { url: 'landing.html?scenario=quarantine&step=1&theme=light&lens=expanded', hold: 5000 },
  { url: 'pipeline.html?autoplay=1&theme=dark&lens=expanded', hold: 33000 },
  { url: 'lens-sheet.html?theme=light&lens=collapsed', hold: 5000 },
  { url: 'workspace.html?theme=light&lens=collapsed', hold: 5000 },
  { url: 'onboarding.html?step=1&kind=csv.batch&validated=1&theme=dark&lens=collapsed', hold: 4000 },
  { url: 'landing.html?theme=dark&scenario=source-failure&step=5&lens=expanded', hold: 4000 },
];

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-record-chrome-${process.pid}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, tries = 80) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return r; } catch {} await sleep(150); } throw new Error('timeout ' + url); }
await waitFor(`http://127.0.0.1:${PORT}/landing.html`);
await waitFor(`http://127.0.0.1:${CDP}/json/version`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
let frameIdx = 0; const frames = []; let recording = false;
ws.addEventListener('message', async (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
  if (m.method === 'Page.screencastFrame') {
    const { data, metadata, sessionId } = m.params;
    if (recording) {
      const fname = `f_${String(frameIdx).padStart(5, '0')}.jpg`;
      frames.push({ file: fname, t: metadata.timestamp });
      frameIdx += 1;
      await writeFile(path.join(framesDir, fname), Buffer.from(data, 'base64'));
    }
    c('Page.screencastFrameAck', { sessionId }).catch(() => {});
  }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/landing.html?theme=dark` });
await sleep(1200);
await c('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
recording = true;

const t0 = Date.now();
for (const seg of TOUR) {
  await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/${seg.url}` });
  await sleep(seg.hold);
  console.log(`recorded ${((Date.now() - t0) / 1000).toFixed(1)}s · ${frames.length} frames`);
}
recording = false;
await c('Page.stopScreencast').catch(() => {});
console.log('frames', frames.length);
if (frames.length < 10) { console.error('not enough frames'); cleanup(); process.exit(1); }

// build concat list with real timestamps
let list = '';
for (let i = 0; i < frames.length; i++) {
  const dur = Math.max(0.01, (i < frames.length - 1 ? frames[i + 1].t - frames[i].t : 0.08));
  list += `file '${path.join(framesDir, frames[i].file)}'\nduration ${dur.toFixed(4)}\n`;
}
list += `file '${path.join(framesDir, frames[frames.length - 1].file)}'\n`;
const listPath = path.join(framesDir, 'list.txt');
await writeFile(listPath, list);
const outMp4 = path.join(here, 'walkthrough.mp4');
const total = (frames[frames.length - 1].t - frames[0].t).toFixed(1);
console.log('encoding', frames.length, 'frames over', total, 's');
const ff = spawn(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fps=15,scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-movflags', '+faststart', outMp4], { stdio: 'inherit' });
await new Promise((r) => ff.on('exit', r));
cleanup();
process.exit(0);
