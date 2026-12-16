#!/usr/bin/env node
/**
 * Capture one continuous, real-time browser recording of a full interaction session on the
 * built LiveLens bundle, then encode it with the ffmpeg binary Playwright ships (there is no
 * system ffmpeg on this host).
 *
 * Frame source: Chrome's Page.startScreencast, acknowledged immediately. Chrome emits a frame
 * whenever the page paints, so a visible cursor overlay driven by requestAnimationFrame keeps
 * the compositor painting every vsync — that is what lifts the capture rate to ~55-60 fps
 * (the prior screenshot-free recording captured only ~9 fps because the UI changes slowly).
 * We do not run a screenshot loop and the cadence is not set by wall-clock timers.
 *
 * Encoding: the stripped Playwright ffmpeg has no concat demuxer, so we build a constant
 * 60 fps presentation timeline in which each output frame holds the most recent captured frame
 * for its presentation time (metadata.timestamp). Nothing is sped up or cut and no motion is
 * invented — frames are held, not interpolated — and the encoded duration equals the real
 * session length. Per-segment capture intervals are measured from the frame timestamps.
 *
 * This drives the same CDP contract as the harnesses: it assumes `vite preview` is serving the
 * built bundle at LIVELENS_FRONTEND_PORT and a Chrome with --remote-debugging-port is on
 * CHROME_DEVTOOLS. Run the release gate first, or point it at a preview you started yourself.
 *
 *   LIVELENS_FRONTEND_PORT=5277 CHROME_DEVTOOLS=9447 \
 *     node scripts/capture-motion-recording.mjs --out evidence/polish-residuals/session.webm
 *
 * Options: --out <file.webm>  --width 1440  --height 900  --theme light|dark  --fps 60  --work <dir>
 */
import { mkdir, writeFile, rm, open, readdir } from 'node:fs/promises';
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
const outFps = Number(arg('fps', '60'));
const work = path.resolve(arg('work', path.join(homedir(), '.capy/work/gnar61-recording')));
const out = path.resolve(arg('out', path.join(work, 'session.webm')));
const statsPath = path.join(path.dirname(out), 'capture-stats.json');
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
// Steer the visible cursor at the target, then click it.
const pointAt = selector => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return false;
  const r = el.getBoundingClientRect();
  window.__cursorTarget = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  return true;
})()`);
const click = async selector => { await pointAt(selector); await wait(120); await ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ${selector}'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`); };
const clickText = async (selector, text) => { await ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find(n => (n.textContent||'').includes(${JSON.stringify(text)})); if (!el) throw new Error('missing text ${text}'); const r = el.getBoundingClientRect(); window.__cursorTarget = { x: r.left + r.width/2, y: r.top + r.height/2 }; el.scrollIntoView({block:'center'}); el.click(); return true; })()`); };
const setSelect = (selector, value) => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);
const setRange = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(el, '3'); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()`);

await c('Page.enable');
await c('Runtime.enable');
await c('Network.enable');
await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
await c('Emulation.setEmulatedMedia', { features: [] });

await c('Page.navigate', { url: `${base}/` });
await wait(1200);
await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);

// Visible cursor: a real overlay element eased toward a target by requestAnimationFrame. Its
// continuous motion makes the compositor paint every frame, which is what drives screencast
// cadence — there is no screenshot/timer loop. A tiny idle wobble keeps frames flowing while
// the page itself is momentarily still.
await ev(`(() => {
  const cur = document.createElement('div');
  cur.id = '__rec_cursor';
  cur.style.cssText = 'position:fixed;left:0;top:0;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#ff3b30;box-shadow:0 0 0 2px #fff,0 2px 6px rgba(0,0,0,.45);z-index:2147483647;pointer-events:none;will-change:transform';
  document.body.appendChild(cur);
  window.__cursorTarget = { x: ${Math.round(width / 2)}, y: ${Math.round(height / 2)} };
  let x = window.__cursorTarget.x, y = window.__cursorTarget.y, t = 0;
  const loop = () => {
    t += 1;
    const tg = window.__cursorTarget;
    x += (tg.x - x) * 0.18;
    y += (tg.y - y) * 0.18;
    const wob = Math.sin(t / 22) * 1.7;
    cur.style.transform = 'translate(' + (x + wob) + 'px,' + (y - wob) + 'px)';
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return true;
})()`);

// Begin recording once the landing has painted, then run one continuous session.
capturing = true;
await c('Page.startScreencast', { format: 'jpeg', quality: 74, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
const startedAt = Date.now();
await wait(400);

const segments = [];
const step = async (label, run) => {
  process.stdout.write(`  · ${label}\n`);
  const startTs = frames.length ? frames[frames.length - 1].timestamp : 0;
  const startIdx = frames.length;
  await run();
  await wait(400);
  const endTs = frames.length ? frames[frames.length - 1].timestamp : startTs;
  const inside = frames.slice(startIdx).map(f => f.timestamp);
  segments.push({ label, frames: frames.length - startIdx, startTs, endTs, times: inside });
};

await step('landing: hero playback running', async () => { await wait(7000); });
await step('navigate into the playground (content entrance)', async () => { await click('.hero-actions .button.primary'); await wait(2200); });
await step('play', async () => { await click('[data-control="toggle"]'); await wait(4200); });
await step('scrub the timeline (instant handle)', async () => { await pointAt('.pg-scrub-range'); await setRange('.pg-scrub-range'); await wait(1600); });
await step('stage selection (in-place transition)', async () => { await click('.pg-stage:nth-child(2) .pg-stage-btn'); await wait(900); await click('.pg-stage:nth-child(4) .pg-stage-btn'); await wait(1200); });
await step('scenario dropdown', async () => { await pointAt('#scenario-select'); await setSelect('#scenario-select', 'source-failure'); await wait(1400); });
await step('open architecture checker (tab switch)', async () => { await click('.playground-tabs a[href="#playground/architecture"]'); await wait(2000); });
await step('choose a preset', async () => { await click('.cw-starters .starter:nth-child(2)'); await wait(1400); });
await step('validate (checker)', async () => { await click('.checker-form .cw-actions .button.primary'); await wait(2000); });
await step('back to landing (entrance)', async () => { await click('.brand-link'); await wait(2000); });
await step('theme change (public)', async () => { await pointAt('.icon-button'); await ev(`document.querySelector('.icon-button').click()`); await wait(1400); });
await step('open the workspace', async () => { await ev(`document.querySelector('.public-nav a[href="#home"]').click()`); await wait(2200); });
await step('slow-3G: sources skeleton then content', async () => {
  await c('Network.emulateNetworkConditions', { offline: false, latency: 500, downloadThroughput: 400*1024/8, uploadThroughput: 400*1024/8, connectionType: 'cellular3g' });
  await clickText('.rail .nav', 'Sources');
  await wait(4600);
  await c('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1, connectionType: 'none' });
  await wait(1400);
});
await step('pending validate with inline spinner', async () => { await click('.source-row [data-action="validate"]'); await wait(2000); });
await step('rapid double-click does not duplicate', async () => { await click('.source-row [data-action="validate"]'); await click('.source-row [data-action="validate"]'); await wait(2200); });
await step('open remove dialog, then cancel', async () => { await click('.source-row [data-action="remove"]'); await wait(1400); await clickText('.dlg-actions .action', 'Cancel'); await wait(1000); });
await step('open recorded runs (async panel)', async () => { await clickText('.rail .nav', 'Recorded Runs'); await wait(2200); });
await step('recorded run error + retry', async () => { await clickText('.action', 'Retry'); await wait(1800); });
await step('mode tooltip', async () => { await pointAt('.mode'); await wait(2600); });
await step('theme change (workspace)', async () => { await pointAt('.icon-button'); await ev(`document.querySelector('.icon-button').click()`); await wait(1600); });

await wait(400);
await c('Page.stopScreencast');
capturing = false;
const durationMs = Date.now() - startedAt;
await ev(`document.getElementById('__rec_cursor')?.remove()`).catch(() => {});

// Gather the frames that reached disk.
await wait(500);
const fs = await import('node:fs/promises');
const present = new Set(await fs.readdir(framesDir));
const ordered = frames.filter(f => present.has(f.file)).sort((a, b) => a.timestamp - b.timestamp);
if (ordered.length < 10) throw new Error(`only ${ordered.length} frames captured`);

const rel = f => f.timestamp - ordered[0].timestamp;
const lastRel = rel(ordered[ordered.length - 1]);
const outFrames = Math.max(1, Math.round(lastRel * outFps) + 1);

// Build a constant outFps presentation timeline: each output tick holds the most recent
// captured frame at its presentation time. Frames are held, never interpolated.
const chunk = await fs.readFile(path.join(framesDir, ordered[0].file));
const handle = await open(path.join(work, 'stream.mjpeg'), 'w');
let ci = 0;
let lastIdx = 0;
for (let k = 0; k < outFrames; k += 1) {
  const t = k / outFps;
  while (ci + 1 < ordered.length && rel(ordered[ci + 1]) <= t) ci += 1;
  if (ci !== lastIdx) { lastIdx = ci; }
  const buf = await fs.readFile(path.join(framesDir, ordered[ci].file));
  await handle.write(buf);
}
await handle.close();

const streamPath = path.join(work, 'stream.mjpeg');
const ffArgs = [
  '-y', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-framerate', String(outFps), '-i', streamPath,
  '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
  '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '34', '-g', String(outFps),
  '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-an', out,
];
process.stdout.write(`  · encoding ${outFrames} frames at ${outFps}fps from ${ordered.length} captured frames (${(durationMs / 1000).toFixed(1)}s real) -> ${out}\n`);
execFileSync(ffmpeg, ffArgs, { stdio: 'inherit' });

// Measured capture statistics from the frame metadata timestamps.
const deltasMs = [];
for (let i = 1; i < ordered.length; i += 1) deltasMs.push((rel(ordered[i]) - rel(ordered[i - 1])) * 1000);
const mean = xs => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const segmentStats = segments.map(s => {
  const ds = [];
  for (let i = 1; i < s.times.length; i += 1) ds.push((s.times[i] - s.times[i - 1]) * 1000);
  const active = s.times.length > 0 ? s.times[s.times.length - 1] - s.times[0] : 0;
  return {
    label: s.label,
    frames: s.times.length,
    capturedFps: active > 0 ? Number((s.times.length / active).toFixed(1)) : null,
    maxIntervalMs: ds.length ? Number(Math.max(...ds).toFixed(1)) : null,
    meanIntervalMs: ds.length ? Number(mean(ds).toFixed(1)) : null,
    pctUnder33ms: ds.length ? Number(((ds.filter(d => d < 33).length / ds.length) * 100).toFixed(1)) : null,
  };
});
const interactive = deltasMs.filter(d => d < 200);
const stats = {
  out,
  captureRoute: 'Page.startScreencast (jpeg) with an rAF-driven visible cursor overlay; immediate frame ack; constant-60fps presentation timeline built from frame metadata.timestamp',
  width, height, theme,
  capturedFrames: ordered.length,
  outFrames,
  durationSeconds: Number((durationMs / 1000).toFixed(2)),
  capturedAvgFps: Number((ordered.length / (durationMs / 1000)).toFixed(1)),
  capturedMeanIntervalMs: Number(mean(deltasMs).toFixed(1)),
  capturedMinIntervalMs: Number(Math.min(...deltasMs).toFixed(1)),
  capturedMaxIntervalMs: Number(Math.max(...deltasMs).toFixed(1)),
  capturedPctUnder33ms: Number(((deltasMs.filter(d => d < 33).length / deltasMs.length) * 100).toFixed(1)),
  interactivePctUnder33ms: Number(((interactive.filter(d => d < 33).length / Math.max(1, interactive.length)) * 100).toFixed(1)),
  segments: segmentStats,
  ffmpeg,
};
await writeFile(statsPath, JSON.stringify(stats, null, 2));
console.log(JSON.stringify(stats, null, 1));
ws.close();
