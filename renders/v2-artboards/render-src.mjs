// Render every Flume source still into src/ (one Chrome per frame, small pool).
// usage: node render-src.mjs [only=<substring>] [parallel=3]
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://127.0.0.1:8421';
const OUT = resolve(HERE, 'src');
const CHROME = process.env.CHROME || 'google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const only = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5);
const parallel = +(process.argv.find((a) => a.startsWith('parallel=')) || 'parallel=3').split('=')[1];

const PEB = [
  { n: 'idle', state: 0, eye: 0.050, aspect: 1.0, look: 0, lean: 0, lift: 0 },
  { n: 'explaining', state: 1, eye: 0.082, aspect: 1.08, look: 0.28, lean: -0.05, lift: 0.02 },
  { n: 'validating', state: 2, eye: 0.078, aspect: 0.40, look: 0.0, lean: 0.02, lift: 0 },
  { n: 'processing', state: 3, eye: 0.068, aspect: 0.88, look: -0.42, lean: 0, lift: 0 },
  { n: 'waiting', state: 4, eye: 0.050, aspect: 0.52, look: -0.1, lean: -0.03, lift: 0 },
  { n: 'warning', state: 5, eye: 0.086, aspect: 1.08, look: 0.34, lean: 0.04, lift: 0 },
  { n: 'failure', state: 6, eye: 0.068, aspect: 0.26, look: -0.2, lean: 0.08, lift: 0 },
  { n: 'recovery', state: 7, eye: 0.080, aspect: 1.12, look: 0.1, lean: -0.04, lift: 0.03 }
];
const MECH = ['collect', 'store', 'clean', 'analyse', 'deliver'];

const FRAMES = [];
for (const theme of ['dark', 'light']) {
  FRAMES.push({ out: `scene-desktop-${theme}.png`, q: `kind=line&theme=${theme}&w=1080&h=676&tx=-0.2&ty=1.74&dist=10.4&fov=2.0&s=backpressure` });
  FRAMES.push({ out: `scene-tablet-${theme}.png`, q: `kind=line&theme=${theme}&w=760&h=420&tx=-0.2&ty=0.98&dist=8.6&fov=2.0&s=backpressure` });
}
FRAMES.push({ out: 'line-wide-dark.png', q: 'kind=line&theme=dark&w=1800&h=470&tx=-0.1&ty=0.40&dist=4.7&fov=2.10&s=normal' });
for (let i = 0; i < 5; i++) {
  FRAMES.push({ out: `mech-${MECH[i]}-dark.png`, q: `kind=mech&theme=dark&i=${i}&w=640&h=680&dist=3.5&s=normal` });
}
const ROWS = [['normal', 1.0], ['backpressure', 1.0], ['quarantine', 1.0], ['failure', 1.0], ['recovery', 3.4]];
for (const [s, t] of ROWS) {
  FRAMES.push({ out: `row-${s}-dark.png`, q: `kind=line&theme=dark&w=1000&h=290&tx=-0.1&ty=0.30&dist=4.3&fov=2.05&s=${s}&t=${t}` });
}
for (const p of PEB) {
  FRAMES.push({ out: `pebble-${p.n}-dark.png`, q: `kind=pebble&theme=dark&w=380&h=420&state=${p.state}&eye=${p.eye}&aspect=${p.aspect}&look=${p.look}&lean=${p.lean}&lift=${p.lift}&tx=0.02&ty=0.56&dist=3.0&fov=2.0` });
  FRAMES.push({ out: `pebble-${p.n}-40.png`, q: `kind=pebble&theme=dark&w=40&h=40&state=${p.state}&eye=${p.eye}&aspect=${p.aspect}&look=${p.look}&lean=${p.lean}&lift=${p.lift}&tx=0.02&ty=0.56&dist=3.0&fov=2.0` });
}
for (const theme of ['dark', 'light']) {
  for (let i = 0; i < 5; i++) {
    FRAMES.push({ out: `mob-${MECH[i]}-${theme}.png`, q: `kind=mech&theme=${theme}&i=${i}&w=320&h=268&dist=2.9&ty=0.32&s=normal` });
  }
}
FRAMES.push({ out: 'pebble-hero-dark.png', q: 'kind=pebble&theme=dark&w=640&h=740&state=1&eye=0.08&aspect=1.08&look=0.28&lean=-0.05&lift=0.02&tx=0.02&ty=0.56&dist=3.0&fov=2.0' });
for (const theme of ['dark', 'light']) {
  FRAMES.push({ out: `pebble-bubble-${theme}.png`, q: `kind=pebble&theme=${theme}&w=160&h=196&state=1&eye=0.08&aspect=1.08&look=0.5&lean=-0.05&lift=0.02&tx=0.03&ty=0.56&dist=2.9&fov=2.0` });
}

const todo = FRAMES.filter((f) => !only || f.out.includes(only));

async function shoot(frame) {
  const CDP = 9511 + Math.floor(Math.random() * 900);
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/livelens-src-${process.pid}-${CDP}`, 'about:blank'], { stdio: 'ignore' });
  let code = 0;
  try {
    let tabs;
    for (let i = 0; i < 120; i++) {
      try { const r = await fetch(`http://127.0.0.1:${CDP}/json`); if (r.ok) { tabs = await r.json(); break; } } catch {}
      await sleep(150);
    }
    const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    let id = 0; const pending = new Map(); const logs = [];
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); return; }
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    });
    const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
    await c('Page.enable'); await c('Runtime.enable');
    await c('Page.navigate', { url: `${BASE}/src.html?${frame.q}` });
    const t0 = Date.now();
    let png = null, doneAt = 0;
    while (Date.now() - t0 < 600000) {
      const r = await c('Runtime.evaluate', { expression: 'window.__png || ""', returnByValue: true });
      if (r.result.value) { png = r.result.value; break; }
      const rr = await c('Runtime.evaluate', { expression: 'window.__done === true', returnByValue: true });
      if (rr.result.value === true) {
        if (!doneAt) doneAt = Date.now();
        if (Date.now() - doneAt > 3000) { logs.push('done without png'); break; }
      }
      await sleep(400);
    }
    if (png) {
      await mkdir(OUT, { recursive: true });
      await writeFile(resolve(OUT, frame.out), Buffer.from(png.split(',')[1], 'base64'));
      console.log(`${frame.out} ${((Date.now() - t0) / 1000).toFixed(0)}s${logs.length ? ' ERR ' + logs.join(' | ').slice(0, 200) : ''}`);
    } else {
      console.error(`${frame.out} FAILED${logs.length ? ' ' + logs.join(' | ').slice(0, 300) : ''}`);
      code = 1;
    }
  } catch (e) { console.error(frame.out, 'failed', e.message); code = 1; }
  try { chrome.kill(); } catch {}
  return code;
}

let next = 0, bad = 0;
async function worker() {
  while (next < todo.length) {
    const f = todo[next++];
    bad += await shoot(f);
  }
}
await Promise.all(Array.from({ length: Math.min(parallel, todo.length) }, () => worker()));
console.log(`done: ${todo.length} frames, ${bad} failed`);
process.exit(bad ? 1 : 0);
