/**
 * Evidence screenshots for the Data Sources workspace: running, failed, empty and
 * the removal confirmation, in both themes, at 1440x900 and 390x844.
 * Requires the reference server and Vite already running; writes to
 * evidence/sources-ui/.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5197'}`;
const apiBase = `http://127.0.0.1:${process.env.SOURCES_API_PORT || '8031'}`;
const out = new URL('../../evidence/sources-ui/', import.meta.url);
await mkdir(out, { recursive: true });
const tabs = await (await fetch('http://localhost:9227/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const api = async (path, init) => { const res = await fetch(`${apiBase}${path}`, { ...init, headers: { 'Content-Type': 'application/json' } }); return res.json(); };
const create = (kind, config = {}) => api('/sources', { method: 'POST', body: JSON.stringify({ kind, config, enabled: true }) }).then(r => r.source);
const control = (sourceId, action) => api(`/sources/${sourceId}/${action}`, { method: 'POST' });

async function shot(name) {
  const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(new URL(name, out), Buffer.from(data, 'base64'));
  console.log(`evidence/sources-ui/${name}`);
}
async function open(theme) {
  await c('Page.navigate', { url: 'about:blank' });
  await wait(100);
  await c('Page.navigate', { url: `${ui}/#sources` });
  await wait(1600);
  for (let i = 0; i < 4; i++) { if (!(await ev(`document.body.innerText.includes('The API did not answer')`))) break; await ev(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Retry'); if(b) b.click(); return !!b;})()`); await wait(700); }
  await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
  await wait(300);
  await ev(`(()=>{const el=document.querySelector('.sources-workspace'); if(el) el.scrollIntoView({block:'start'}); return true;})()`);
  await wait(300);
}
async function until(expression, label, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const v = await ev(expression); if (v) return v; await wait(120); }
  throw new Error(`timed out waiting for ${label}`);
}

await c('Page.enable'); await c('Runtime.enable');
for (const [vp, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
  for (const theme of ['light', 'dark']) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });

    await api('/_reset', { method: 'POST' });
    const running = await create('wikimedia.recentchange', { user_agent: 'LiveLens evidence (operator@example.test)' });
    await control(running.id, 'start');
    await open(theme);
    await shot(`${theme}-${vp}-running.png`);

    await api('/_reset', { method: 'POST' });
    const broken = await create('usgs.earthquake.summary', { endpoint: 'https://fail.example/feed', poll_interval_seconds: 60 });
    await api(`/sources/${broken.id}/validate`, { method: 'POST' });
    await open(theme);
    await shot(`${theme}-${vp}-failed.png`);

    await api('/_reset', { method: 'POST' });
    await open(theme);
    await until(`!!document.querySelector('[data-testid="sources-empty"]')`, 'empty state');
    await shot(`${theme}-${vp}-empty.png`);

    await api('/_reset', { method: 'POST' });
    await create('usgs.earthquake.summary', { poll_interval_seconds: 60 });
    await open(theme);
    await until(`!!document.querySelector('[data-source-id] [data-action="remove"]')`, 'remove control');
    await ev(`(()=>{document.querySelector('[data-source-id] [data-action="remove"]').click(); return true;})()`);
    await until(`!!document.querySelector('[data-testid="remove-dialog"]')`, 'remove dialog');
    await shot(`${theme}-${vp}-removal.png`);
  }
}
ws.close();
