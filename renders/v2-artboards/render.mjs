// Capture every Flume artboard target to png/.
// usage: node render.mjs [only=<substring>]   (needs a static server at BASE, default http://127.0.0.1:8421)
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE || 'http://127.0.0.1:8421';
const OUT = resolve(HERE, 'png');
const CHROME = process.env.CHROME || 'google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SHOTS = [
  { file: '01-landing-desktop-dark.png', url: '/landing.html?layout=desktop&theme=dark', w: 1440, h: 900 },
  { file: '01-landing-desktop-light.png', url: '/landing.html?layout=desktop&theme=light', w: 1440, h: 900 },
  { file: '01-landing-tablet-dark.png', url: '/landing.html?layout=tablet&theme=dark', w: 834, h: 1112 },
  { file: '01-landing-tablet-light.png', url: '/landing.html?layout=tablet&theme=light', w: 834, h: 1112 },
  { file: '01-landing-mobile-dark.png', url: '/landing.html?layout=mobile&theme=dark', w: 390, h: 844 },
  { file: '01-landing-mobile-light.png', url: '/landing.html?layout=mobile&theme=light', w: 390, h: 844 },
  { file: '02-mechanisms.png', url: '/mechanisms.html', w: 2400, h: 1500, full: true },
  { file: '03-states.png', url: '/states.html', w: 2400, h: 1500, full: true },
  { file: '04-lumen-pebble.png', url: '/lumen.html', w: 2400, h: 1500, full: true },
  { file: '05-workspace-dark-expanded.png', url: '/workspace.html?theme=dark&viz=expanded', w: 1440, h: 900 },
  { file: '05-workspace-dark-collapsed.png', url: '/workspace.html?theme=dark&viz=collapsed', w: 1440, h: 900 },
  { file: '05-workspace-light-expanded.png', url: '/workspace.html?theme=light&viz=expanded', w: 1440, h: 900 },
  { file: '05-workspace-light-collapsed.png', url: '/workspace.html?theme=light&viz=collapsed', w: 1440, h: 900 },
  { file: '06-visual-system.png', url: '/system.html', w: 1600, h: 1200, full: true, wait: 'document.fonts.status==="loaded"' },
  { file: '07-compare.png', url: '/compare.html', w: 2400, h: 1500, full: true }
];

const only = (process.argv.find((a) => a.startsWith('only=')) || '').slice(5);

async function shoot(shot) {
  const CDP = 9511 + Math.floor(Math.random() * 400);
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/livelens-render-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
  let code = 0;
  try {
    let tabs;
    for (let i = 0; i < 100; i++) {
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
    await c('Emulation.setDeviceMetricsOverride', { width: shot.w, height: shot.h, deviceScaleFactor: 1, mobile: shot.w < 500 });
    await c('Page.navigate', { url: BASE + shot.url });
    const wait = shot.wait || 'window.__done === true';
    const t0 = Date.now();
    let ok = false;
    while (Date.now() - t0 < 300000) {
      const r = await c('Runtime.evaluate', { expression: `(()=>{try{return (${wait})}catch(e){return false}})()`, returnByValue: true });
      if (r.result.value === true) { ok = true; break; }
      await sleep(400);
    }
    await sleep(700);
    let params = { format: 'png' };
    if (shot.full) {
      const m = await c('Page.getLayoutMetrics');
      const cs = m.cssContentSize || m.contentSize;
      params = { format: 'png', clip: { x: 0, y: 0, width: Math.ceil(cs.width), height: Math.ceil(cs.height), scale: 1 }, captureBeyondViewport: true };
    }
    const { data } = await c('Page.captureScreenshot', params);
    await mkdir(OUT, { recursive: true });
    await writeFile(resolve(OUT, shot.file), Buffer.from(data, 'base64'));
    console.log(`${shot.file} ok=${ok} ${((Date.now() - t0) / 1000).toFixed(1)}s${logs.length ? ' ERR ' + logs.join(' | ').slice(0, 300) : ''}`);
  } catch (e) { console.error(shot.file, 'failed', e.message); code = 1; }
  try { chrome.kill(); } catch {}
  return code;
}

let bad = 0;
for (const shot of SHOTS) {
  if (only && !shot.file.includes(only)) continue;
  bad += await shoot(shot);
}
process.exit(bad);
