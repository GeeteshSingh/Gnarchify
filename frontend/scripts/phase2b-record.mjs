// Short interaction recording of the Flume Phase 2B pipeline laboratory: drives the real built app in
// headless Chrome and records the screen through CDP screencast, then encodes with ffmpeg.
// Usage: node frontend/scripts/phase2b-record.mjs  (after npm run build)
import { spawn } from 'node:child_process';
import { writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outMp4 = path.join(root, 'renders/v2-phase2b/interaction.mp4');
const CHROME = process.env.CHROME || 'google-chrome';
const FFMPEG = process.env.FFMPEG || path.join(os.homedir(), 'tools/ffmpeg/ffmpeg-7.0.2-amd64-static/ffmpeg');
const PORT = Number(process.env.PHASE2B_REC_PORT || 8486);
const CDP = Number(process.env.PHASE2B_REC_CDP || 9637);
const framesDir = path.join(os.homedir(), '.capy/work/gnar83-record-frames');
await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
await mkdir(path.dirname(outMp4), { recursive: true });

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', dist], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2b-rec-${process.pid}`, '--window-size=1440,900', 'about:blank',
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


// ---- desktop lab (light): scenarios, mechanisms, scrubbing, speed, records, Lumen
await viewport(1440, 900);
await c('Page.navigate', { url: base });
await sleep(1200);
await ev(`localStorage.setItem('livelens.theme','light')`);
await c('Page.navigate', { url: base + '?_=1#lab' });
await sleep(2600);
await c('Page.startScreencast', { format: 'jpeg', quality: 86, maxWidth: 1440, maxHeight: 900, everyNthFrame: 1 });
recording = true;
await sleep(3200);
mark('lab opens on backpressure at Store');
await ev(`document.querySelector('.fl-hit[data-stage-index="2"]').click()`);
await sleep(2200);
mark('clicking the mechanism selects Clean');
await ev(`(()=>{ const el = document.querySelector('[data-testid="scrub"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '6'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
await sleep(2200);
mark('scrub the timeline to step 6');
await ev(`document.querySelector('.fl-lab__speedbtn[data-speed="2"]').click()`);
await sleep(500);
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(2600);
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(900);
mark('2x playback');
await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="quarantine"]').click()`);
await sleep(2000);
await ev(`(()=>{ const b = document.querySelector('.fl-lab__record[data-outcome="quarantined"]'); if (b) b.click(); return !!b; })()`);
await sleep(2600);
mark('quarantine: record explanation and Lumen answers');
await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="source-failure"]').click()`);
await sleep(2200);
mark('source failure: Collect failed');
await ev(`document.querySelector('.fl-lab__nav [data-nav="recovery"]').click()`);
await sleep(2400);
mark('Lumen navigation: jump to the recovered step');
await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="normal"]').click()`);
await sleep(1800);
await ev(`document.querySelector('.fl-lab__stageselbtn[data-stage-index="3"]').click()`);
await sleep(1800);
mark('normal: stage selector');
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(2200);
mark('lab in dark theme');

// ---- mobile lab (dark -> light)
await viewport(390, 844);
await c('Page.navigate', { url: base + '?_=2#lab' });
await sleep(2800);
mark('mobile lab');
await ev(`(() => { const el = document.querySelector('.fl-lab__stage'); const fire = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 200, pointerId: 1 })); fire('pointerdown', 320); fire('pointerup', 120); return true; })()`);
await sleep(1600);
mark('mobile swipe steps the run');
await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="quarantine"]').click()`);
await sleep(1800);
await ev(`(()=>{ const b = document.querySelector('.fl-lab__record[data-outcome="quarantined"]'); if (b) b.click(); return !!b; })()`);
await sleep(2600);
mark('mobile: quarantined record explanation');
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(2000);
mark('mobile lab: light theme');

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
await writeFile(path.join(root, 'renders/v2-phase2b/interaction-marks.json'), JSON.stringify(marks, null, 2));
console.log('wrote', outMp4);
cleanup();
process.exit(0);
