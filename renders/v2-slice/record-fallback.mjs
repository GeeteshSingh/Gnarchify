// Continuous recording of a deliberate WebGL context loss and the Canvas 2D fallback that takes over.
// Usage: node renders/v2-slice/record-fallback.mjs
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME || 'google-chrome';
const FFMPEG = process.env.FFMPEG || path.join(os.homedir(), 'tools/ffmpeg/ffmpeg-7.0.2-amd64-static/ffmpeg');
const PORT = 8425;
const CDP = 9525;
const framesDir = path.join(os.homedir(), '.capy/work/gnar82-fallback-frames');
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-fallback-chrome-${process.pid}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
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
const ev = async (expr) => { const r = await c('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result ? r.result.value : null; };
await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/landing.html?demo=loss&scenario=source-failure&step=4&theme=light&lens=expanded` });
await sleep(900);
await c('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
recording = true;
await sleep(11000);
const state = await ev(`JSON.stringify({ backend: window.__flume && window.__flume.backend, reason: window.__flume && window.__flume.fallbackReason, cov: window.__flume && window.__flume.sampleCoverage && +window.__flume.sampleCoverage().toFixed(3) })`);
console.log('after loss:', state);
recording = false;
await c('Page.stopScreencast').catch(() => {});
let list = '';
for (let i = 0; i < frames.length; i++) {
  const dur = Math.max(0.01, (i < frames.length - 1 ? frames[i + 1].t - frames[i].t : 0.08));
  list += `file '${path.join(framesDir, frames[i].file)}'\nduration ${dur.toFixed(4)}\n`;
}
list += `file '${path.join(framesDir, frames[frames.length - 1].file)}'\n`;
const listPath = path.join(framesDir, 'list.txt');
await writeFile(listPath, list);
const outMp4 = path.join(here, 'fallback.mp4');
console.log('encoding', frames.length, 'frames');
const ff = spawn(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-vf', 'fps=15,scale=1440:900:force_original_aspect_ratio=decrease,pad=1440:900:(ow-iw)/2:(oh-ih)/2,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-movflags', '+faststart', outMp4], { stdio: 'inherit' });
await new Promise((r) => ff.on('exit', r));
cleanup();
process.exit(0);
