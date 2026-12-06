/**
 * Assemble the captured frame sequence into a real WebM video, entirely in headless Chrome
 * (canvas.captureStream + MediaRecorder). No ffmpeg, no dependency.
 *
 *   FRAME_DIR=evidence/demo_frames_2026-12-07 FRAME_PORT=8021 OUT_NAME=demo_2min.webm \
 *     CDP_PORT=9339 node frontend/scripts/demo-assemble.mjs
 *
 * The page is opened on the same origin as the frames (FRAME_PORT) so the canvas is untainted.
 */
import { readFile, stat, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const frameDir = resolve(process.env.FRAME_DIR || 'evidence/demo_frames_2026-12-07');
const framePort = process.env.FRAME_PORT || '8021';
const outName = process.env.OUT_NAME || 'demo_2min.webm';
const cdpPort = process.env.CDP_PORT || '9339';
const wait = ms => new Promise(r => setTimeout(r, ms));

const index = JSON.parse(await readFile(`${frameDir}/index.json`, 'utf8'));
const lastT = index.frames[index.frames.length - 1].t_ms;
const totalMs = Math.min(180000, lastT + 1000);

const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };

await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
await c('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: frameDir }).catch(() => c('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: frameDir, eventsEnabled: true }));
await c('Page.navigate', { url: `http://127.0.0.1:${framePort}/` });
await wait(800);

const frames = index.frames;
const result = await ev(`(async () => {
  const frames = ${JSON.stringify(frames)};
  const totalMs = ${totalMs};
  const canvas = document.createElement('canvas');
  canvas.width = 1440; canvas.height = 900;
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(30);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
  if (!mime) return { error: 'no webm MediaRecorder support' };
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const cache = new Map();
  const load = src => cache.get(src) || new Promise((res, rej) => { const img = new Image(); img.onload = () => { cache.set(src, img); res(img); }; img.onerror = () => rej(new Error('load ' + src)); img.src = src; });
  const draw = img => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 1440, 900);
    const s = Math.min(1440 / img.width, 900 / img.height);
    const w = img.width * s, h = img.height * s;
    ctx.drawImage(img, (1440 - w) / 2, (900 - h) / 2, w, h);
  };
  const first = await load(frames[0].file); draw(first);
  const t0 = performance.now();
  let idx = 0;
  const done = new Promise(res => { rec.onstop = () => res(); });
  rec.start(1000);
  await new Promise(res => {
    let lastDrawn = 0;
    const tick = async () => {
      const el = performance.now() - t0;
      while (idx + 1 < frames.length && frames[idx + 1].t_ms <= el) idx++;
      if (idx !== lastDrawn) { const img = await load(frames[idx].file); draw(img); lastDrawn = idx; }
      if (el >= totalMs) { clearInterval(handle); return res(); }
    };
    const handle = setInterval(tick, 100);
  });
  rec.stop();
  await done;
  const blob = new Blob(chunks, { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = ${JSON.stringify(outName)};
  document.body.appendChild(a); a.click();
  return { mime, bytes: blob.size, frames: frames.length, totalMs };
})()`, true).catch(e => ({ error: String(e) }));

console.log('assemble:', JSON.stringify(result));
ws.close();

// Wait for the download to land.
const target = `${frameDir}/${outName}`;
for (let i = 0; i < 60; i++) {
  try { const s = await stat(target); if (s.size > 0) { console.log('wrote', target, s.size); process.exit(0); } } catch {}
  await wait(500);
}
const leftovers = (await readdir(frameDir)).filter(f => f.endsWith('.webm'));
console.log('no expected file; webm present:', leftovers);
