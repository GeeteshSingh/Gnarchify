/**
 * Real capture of the two-minute DEMO_REPLAY walkthrough.
 *
 * Drives headless Chrome through the recorded walkthrough in real time and captures one JPEG
 * frame per ~second to disk, with a timestamp for each. Frames are real screenshots taken from
 * the served build; the timeline is wall-clock time. See docs/DEMO_2MIN.md for the walkthrough
 * and scripts/demo_2min.sh for the non-recording version.
 *
 *   FRAME_DIR=evidence/demo_frames_2026-12-07 BASE=http://127.0.0.1:8020 CDP_PORT=9339 \
 *     node frontend/scripts/demo-capture.mjs
 */
import { writeFile, mkdir } from 'node:fs/promises';

const base = process.env.BASE || 'http://127.0.0.1:8020';
const cdpPort = process.env.CDP_PORT || '9339';
const dir = process.env.FRAME_DIR || 'evidence/demo_frames_2026-12-07';
const DURATION_MS = Number(process.env.DURATION_MS || 120000);
const wait = ms => new Promise(r => setTimeout(r, ms));

await mkdir(dir, { recursive: true });
const tabs = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => { const r = await c('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };

const setDesktop = () => c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const setMobile = () => c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
const shot = async name => { const { data } = await c('Page.captureScreenshot', { format: 'jpeg', quality: 78 }); await writeFile(`${dir}/${name}`, Buffer.from(data, 'base64')); };

await c('Page.enable'); await c('Runtime.enable');
const t0 = Date.now();
const elapsed = () => Date.now() - t0;

// Walkthrough script: each step fires once when the clock passes its time (ms).
let step = 0;
const steps = [
  [10_000, async () => { await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Historical replay')); if (b) b.click(); })()`); }],
  [46_000, async () => { await ev(`(() => { const b = Array.from(document.querySelectorAll('button')).find(b => (b.getAttribute('aria-label')||'').startsWith('Theme')); if (b) b.click(); })()`); }],
  [76_000, async () => { await setMobile(); }],
  [104_000, async () => { await setDesktop(); }],
];

await setDesktop();
await c('Page.navigate', { url: base });
await wait(1500);

const frames = [];
let n = 0;
while (elapsed() < DURATION_MS) {
  while (step < steps.length && elapsed() >= steps[step][0]) { await steps[step][1](); step++; }
  const name = `frame_${String(n).padStart(4, '0')}.jpg`;
  await shot(name);
  frames.push({ t_ms: elapsed(), file: name });
  n++;
  await wait(1000);
}

await writeFile(`${dir}/index.json`, JSON.stringify({
  captured_at: new Date().toISOString(),
  base,
  duration_ms: elapsed(),
  frame_count: frames.length,
  kind: 'timed frame sequence (real screenshots, one per second)',
  note: 'This is a frame sequence, not a video, unless demo-assemble.mjs also produced a .webm.',
  frames
}, null, 2));
console.log(JSON.stringify({ frames: frames.length, duration_ms: elapsed(), dir }));
ws.close();
