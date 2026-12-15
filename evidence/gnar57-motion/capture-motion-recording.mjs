#!/usr/bin/env node
/**
 * Capture one continuous, real-time browser recording of a full interaction session on the
 * built LiveLens bundle, then encode it with the ffmpeg binary Playwright ships (there is no
 * system ffmpeg on this host). No animation is sped up or cut: frames are gathered with
 * Chrome's Page.startScreencast and the MJPEG stream is decoded at frames / real elapsed time,
 * so the encoded duration equals the true session length.
 *
 * This drives the same CDP contract as the harnesses: it assumes `vite preview` is serving the
 * built bundle at LIVELENS_FRONTEND_PORT and a Chrome with --remote-debugging-port is on
 * CHROME_DEVTOOLS. Run the release gate first, or point it at a preview you started yourself.
 *
 *   LIVELENS_FRONTEND_PORT=5277 CHROME_DEVTOOLS=9447 \
 *     node scripts/capture-motion-recording.mjs --out evidence/gnar57-motion/session.webm
 *
 * Options: --out <file.webm>  --width 1440  --height 900  --theme light|dark  --work <dir>
 */
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5277'}`;
const cdp = process.env.CHROME_DEVTOOLS || process.env.CDP_PORT || '9447';
const width = Number(arg('width', '1440'));
const height = Number(arg('height', '900'));
const theme = arg('theme', 'light');
const work = path.resolve(arg('work', path.join(homedir(), '.capy/work/gnar57-recording')));
const out = path.resolve(arg('out', path.join(work, 'session.webm')));
const framesDir = path.join(work, 'frames');
const ffmpeg = process.env.FFMPEG || path.join(homedir(), '.cache/ms-playwright/ffmpeg-1013/ffmpeg-linux');

if (!existsSync(ffmpeg)) throw new Error(`no ffmpeg at ${ffmpeg} (set FFMPEG)`);

await rm(framesDir, { recursive: true, force: true });
await mkdir(framesDir, { recursive: true });
await mkdir(path.dirname(out), { recursive: true });

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));

let id = 0;
const pending = new Map();
/** Frames captured from Page.startScreencast: { index, timestamp, file }. */
const frames = [];
let capturing = false;

ws.addEventListener('message', event => {
  const m = JSON.parse(event.data);
  if (m.method === 'Page.screencastFrame' && capturing) {
    const { data, metadata, sessionId } = m.params;
    const index = frames.length;
    const file = `f${String(index).padStart(5, '0')}.jpg`;
    frames.push({ index, timestamp: metadata.timestamp, file });
    // Write synchronously enough to keep order; the frame is a few dozen KB.
    writeFile(path.join(framesDir, file), Buffer.from(data, 'base64')).catch(() => {});
    ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId } }));
    return;
  }
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(m.error.message)) : resolve(m.result);
  }
});

const c = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id; pending.set(n, { resolve, reject });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const click = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ${selector}'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
const setSelect = (selector, value) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);
const setRange = (selector, value) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, String(${JSON.stringify(value)})); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

await c('Page.enable');
await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
// Motion on and the requested theme pinned before the first painted frame.
await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
await c('Emulation.setEmulatedMedia', { features: [] });

await c('Page.navigate', { url: `${base}/` });
await wait(1400);
await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);

// Begin recording once the landing has painted, then run one continuous session.
capturing = true;
await c('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
const startedAt = Date.now();

const steps = [
  ['landing: hero playback running', async () => { await wait(3200); }],
  ['navigate into the playground', async () => { await click('.hero-actions .button.primary'); await wait(1600); }],
  ['play', async () => { await click('[data-control="toggle"]'); await wait(1700); }],
  ['pause', async () => { await click('[data-control="toggle"]'); await wait(900); }],
  ['resume', async () => { await click('[data-control="toggle"]'); await wait(1600); }],
  ['restart', async () => { await click('[data-control="reset"]'); await wait(800); }],
  ['step', async () => { await click('[data-control="step"]'); await wait(850); }],
  ['step again', async () => { await click('[data-control="step"]'); await wait(850); }],
  ['scrub', async () => { await setRange('.pg-scrub-range', 3); await wait(900); }],
  ['stage selection', async () => { await click('.pg-stage:nth-child(2) .pg-stage-btn'); await wait(650); await click('.pg-stage:nth-child(4) .pg-stage-btn'); await wait(700); }],
  ['failure scenario preselected', async () => { await setSelect('#scenario-select', 'source-failure'); await wait(900); }],
  ['failure propagation', async () => { for (let i = 0; i < 3; i += 1) { await click('[data-control="step"]'); await wait(800); } }],
  ['root cause selected', async () => { await click('.pg-stage:nth-child(1) .pg-stage-btn'); await wait(800); }],
  ['open architecture checker', async () => { await click('.playground-tabs a[href="#playground/architecture"]'); await wait(1500); }],
  ['choose a preset', async () => { await ev(`document.querySelectorAll('.cw-starters .starter')[1].scrollIntoView({block:'center'})`); await click('.cw-starters .starter:nth-child(2)'); await wait(1100); }],
  ['validate', async () => { await click('.checker-form .cw-actions .button.primary'); await wait(1500); }],
  ['show findings pane', async () => { await ev(`(() => { const tabs = document.querySelector('.cw-tabs'); const visible = tabs && getComputedStyle(tabs).display !== 'none'; if (visible) { document.querySelector('#cw-tab-findings')?.click(); } return visible; })()`); await wait(900); }],
  ['open a passing rule outcome', async () => { await ev(`document.querySelector('.finding[data-status="passed"] summary')?.scrollIntoView({block:'center'})`); await click('.finding[data-status="passed"] summary'); await wait(1200); }],
  ['back to landing', async () => { await click('.brand-link'); await wait(1600); }],
];

for (const [label, run] of steps) {
  process.stdout.write(`  · ${label}\n`);
  await run();
  await wait(500);
}

await wait(600);
await c('Page.stopScreencast');
capturing = false;
const durationMs = Date.now() - startedAt;

// This Playwright ffmpeg is stripped: its only image input is image2pipe (no concat or
// image2 sequence demuxer). Concatenate the JPEG frames into one MJPEG stream and decode it
// at a constant rate of frames / real elapsed time, so the encoded duration equals the true
// session length — nothing is sped up or cut.
await wait(400);
const fs = await import('node:fs/promises');
const present = new Set(await fs.readdir(framesDir));
const ordered = frames.filter(f => present.has(f.file));
if (ordered.length < 10) throw new Error(`only ${ordered.length} frames captured`);

const parts = [];
for (const f of ordered) parts.push(await fs.readFile(path.join(framesDir, f.file)));
const streamPath = path.join(work, 'stream.mjpeg');
await writeFile(streamPath, Buffer.concat(parts));

const fps = Math.min(30, Math.max(6, ordered.length / Math.max(1, durationMs / 1000)));
const ffArgs = [
  '-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', fps.toFixed(2), '-i', streamPath,
  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
  '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '36',
  '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-an', out,
];
process.stdout.write(`  · encoding ${ordered.length} frames at ${fps.toFixed(2)}fps (${(durationMs / 1000).toFixed(1)}s real) -> ${out}\n`);
execFileSync(ffmpeg, ffArgs, { stdio: 'inherit' });

console.log(JSON.stringify({ out, frames: ordered.length, durationSeconds: Number((durationMs / 1000).toFixed(1)), width, height, theme, ffmpeg }, null, 1));
ws.close();
