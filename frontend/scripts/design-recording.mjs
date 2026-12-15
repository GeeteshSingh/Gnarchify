#!/usr/bin/env node
/**
 * Design recording (GNAR-59): one continuous, real-time capture of a full pointer-driven session
 * on the built bundle across landing, playground, architecture checker, workspace and the
 * recorded run, ending on a theme change. A visible cursor is drawn and moved with real CDP
 * mouse events so the pointer interaction is legible. Nothing is sped up: frames are gathered
 * with Page.startScreencast and decoded at frames / real elapsed time.
 *
 *   LIVELENS_FRONTEND_PORT=5299 CDP_PORT=9451 \
 *     node scripts/design-recording.mjs --out evidence/design-consistency/session.webm
 */
import { mkdir, writeFile, rm, readFile, readdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5299'}`;
const cdp = process.env.CDP_PORT || process.env.CHROME_DEVTOOLS || '9451';
const width = Number(arg('width', '1440'));
const height = Number(arg('height', '900'));
const work = path.resolve(arg('work', path.join(homedir(), '.capy/work/gnar59-recording')));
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
let id = 0; const pending = new Map(); const frames = []; let capturing = false;
ws.addEventListener('message', event => {
  const m = JSON.parse(event.data);
  if (m.method === 'Page.screencastFrame' && capturing) {
    const { data, metadata, sessionId } = m.params;
    const index = frames.length; const file = `f${String(index).padStart(5, '0')}.jpg`;
    frames.push({ index, timestamp: metadata.timestamp, file });
    writeFile(path.join(framesDir, file), Buffer.from(data, 'base64')).catch(() => {});
    ws.send(JSON.stringify({ id: ++id, method: 'Page.screencastFrameAck', params: { sessionId } }));
    return;
  }
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const CURSOR = `(() => { if (document.getElementById('__cur')) return; const d = document.createElement('div'); d.id='__cur'; d.style.cssText='position:fixed;z-index:2147483647;left:0;top:0;width:22px;height:22px;margin:-2px 0 0 -2px;pointer-events:none;transition:transform .09s linear'; d.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2 L3 20 L8 15 L12 22 L15 20 L11 14 L18 14 Z" fill="#111" stroke="#fff" stroke-width="1.4"/></svg>'; document.body.appendChild(d); })()`;
const moveTo = async (x, y) => { await ev(`(() => { const d=document.getElementById('__cur'); if(d) d.style.transform='translate(${Math.round(x)}px,${Math.round(y)}px)'; })()`); await c('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); };
const center = sel => ev(`(() => { const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; el.scrollIntoView({block:'center'}); const b=el.getBoundingClientRect(); return {x:b.x+b.width/2, y:b.y+b.height/2}; })()`);
const clickSel = async sel => {
  let p = await center(sel);
  for (let i = 0; i < 20 && !p; i += 1) { await wait(200); p = await center(sel); }
  if (!p) { const where = await ev(`location.href + ' | h1=' + (document.querySelector('h1')?.textContent||'')`); throw new Error('missing ' + sel + ' at ' + where); } await wait(160); await moveTo(p.x, p.y); await wait(120); await c('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 }); await c('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 }); };
const clickByText = async (sel, text) => { const p = await ev(`(() => { const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.textContent.includes(${JSON.stringify(text)})); if(!el) return null; el.scrollIntoView({block:'center'}); const b=el.getBoundingClientRect(); return {x:b.x+b.width/2,y:b.y+b.height/2}; })()`); if(!p) throw new Error('missing text '+text); await wait(150); await moveTo(p.x,p.y); await wait(120); await c('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1}); await c('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',clickCount:1}); };
const hoverSel = async sel => { const p = await center(sel); if (!p) throw new Error('missing ' + sel); await moveTo(p.x, p.y); };

await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await ev(`(localStorage.setItem('livelens.theme','light'), document.documentElement.dataset.theme='light', true)`);
await c('Page.navigate', { url: `${base}/` }); await wait(1200);
// Force a light start through the app's own preference so the recording opens light and the final
// theme toggle visibly changes to dark (a stored dark theme from a previous run would invert it).
await ev(`localStorage.setItem('livelens.theme','light')`);
await c('Page.reload'); await wait(1600);
await ev(CURSOR);

capturing = true;
await c('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
const startedAt = Date.now();

const steps = [
  ['landing: hero playback', async () => { await moveTo(700, 500); await wait(4200); }],
  ['landing: degrade Clean', async () => { await clickSel('[data-control="degrade"]'); await wait(1500); }],
  ['landing: restore Clean', async () => { await clickSel('[data-control="degrade"]'); await wait(1200); }],
  ['open Live Playground', async () => { await clickSel('.hero-actions .button.primary'); await wait(1800); }],
  ['play', async () => { await clickSel('[data-control="toggle"]'); await wait(1900); }],
  ['pause', async () => { await clickSel('[data-control="toggle"]'); await wait(900); }],
  ['resume', async () => { await clickSel('[data-control="toggle"]'); await wait(1700); }],
  ['restart', async () => { await clickSel('[data-control="reset"]'); await wait(900); }],
  ['step', async () => { await clickSel('[data-control="step"]'); await wait(900); }],
  ['step again', async () => { await clickSel('[data-control="step"]'); await wait(900); }],
  ['scrub to step 4', async () => { const p = await center('.pg-scrub-range'); if (p) { await moveTo(p.x + 60, p.y); await wait(300); await ev(`(() => { const el=document.querySelector('.pg-scrub-range'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,'3'); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); })()`); } await wait(900); }],
  ['select stages', async () => { await clickSel('.pg-stage:nth-child(2) .pg-stage-btn'); await wait(700); await clickSel('.pg-stage:nth-child(4) .pg-stage-btn'); await wait(800); }],
  ['failure scenario', async () => { await hoverSel('#scenario-select'); await wait(200); await ev(`(() => { const el=document.querySelector('#scenario-select'); el.value='source-failure'; el.dispatchEvent(new Event('change',{bubbles:true})); })()`); await wait(1100); }],
  ['failure propagation', async () => { for (let i = 0; i < 3; i += 1) { await clickSel('[data-control="step"]'); await wait(850); } }],
  ['open architecture checker', async () => { await clickSel('.playground-tabs a[href="#playground/architecture"]'); await wait(1800); }],
  ['choose preset', async () => { await clickSel('.cw-starters .starter:nth-child(2)'); await wait(1200); }],
  ['validate', async () => { await clickSel('.checker-form .cw-actions .button.primary'); await wait(1700); }],
  ['expand a finding', async () => { await clickSel('.finding[data-status="passed"] summary'); await wait(1300); }],
  ['enter workspace', async () => { await clickSel('.public-nav a[href="#home"]'); await wait(2000); }],
  ['workspace local setup visible', async () => { await moveTo(700, 400); await wait(1600); }],
  ['open recorded run', async () => { await clickByText('.rail .nav', 'Recorded Runs'); await wait(1900); }],
  ['hover recorded-run mode chip', async () => { await hoverSel('.topbar .mode'); await wait(1800); }],
  ['scroll recorded windows', async () => { await ev('window.scrollTo(0, 360)'); await wait(1200); }],
  ['back to landing', async () => { await clickSel('.brand-link'); await wait(1800); }],
  ['theme change to dark', async () => { await clickSel('.icon-button'); await wait(2600); }],
];

for (const [label, run] of steps) { process.stdout.write(`  · ${label}\n`); await run(); await wait(450); }

await wait(700);
await c('Page.stopScreencast'); capturing = false;
const durationMs = Date.now() - startedAt;
await wait(400);
const present = new Set(await readdir(framesDir));
const ordered = frames.filter(f => present.has(f.file));
if (ordered.length < 10) throw new Error(`only ${ordered.length} frames captured`);
const parts = []; for (const f of ordered) parts.push(await readFile(path.join(framesDir, f.file)));
const streamPath = path.join(work, 'stream.mjpeg');
await writeFile(streamPath, Buffer.concat(parts));
const fps = Math.min(30, Math.max(6, ordered.length / Math.max(1, durationMs / 1000)));
const ffArgs = ['-y','-f','image2pipe','-vcodec','mjpeg','-framerate',fps.toFixed(2),'-i',streamPath,'-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p','-c:v','libvpx-vp9','-b:v','0','-crf','36','-row-mt','1','-deadline','good','-cpu-used','4','-an',out];
process.stdout.write(`  · encoding ${ordered.length} frames at ${fps.toFixed(2)}fps (${(durationMs/1000).toFixed(1)}s real) -> ${out}\n`);
execFileSync(ffmpeg, ffArgs, { stdio: 'inherit' });
console.log(JSON.stringify({ out, frames: ordered.length, durationSeconds: Number((durationMs/1000).toFixed(1)), width, height }, null, 1));
ws.close();
