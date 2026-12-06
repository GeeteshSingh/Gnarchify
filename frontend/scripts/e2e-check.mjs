import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
const tabs = await (await fetch('http://localhost:9227/json')).json(), ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const requests = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const out = process.env.SCREENSHOT_DIR || '/tmp';
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

const checks = {};
for (const [viewport, width, height] of [['desktop', 1440, 900], ['mobile', 320, 800]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await c('Page.navigate', { url: base }); await wait(2500);
  const projection = await ev(`(()=>{const t=document.body.innerText;return {degraded:t.includes('Overall probe status: degraded'),broker:t.includes('reachable'),sourceUnknown:t.includes('Source process liveness: unknown'),overflow:document.documentElement.scrollWidth>innerWidth};})()`);
  assert(projection.degraded && projection.broker && projection.sourceUnknown && !projection.overflow, JSON.stringify(projection));

  await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes('Source Inspector')).click()`); await wait(1500);
  const inspector = await ev(`document.body.innerText.includes('Instantaneous sample') && document.body.innerText.includes('uncalibrated')`);
  assert(inspector);
  await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes('Alerts')).click()`); await wait(1500);
  const alerts = await ev(`document.body.innerText.includes('not persisted alerts')`);
  assert(alerts);

  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Open historical replay')).click()`); await wait(1500);
  const replay = await ev(`(()=>{const t=document.body.innerText,b=document.querySelector('.replay-banner');return {historical:t.includes('NOT LIVE'),recorded:t.includes('2026-12-06T01:59:53.065Z'),integrity:t.includes('Hash links match'),sticky:getComputedStyle(b).position==='sticky',overflow:document.documentElement.scrollWidth>innerWidth};})()`);
  assert(replay.historical && replay.recorded && replay.integrity && replay.sticky && !replay.overflow, JSON.stringify(replay));

  await ev(axe);
  const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id),incomplete:r.incomplete.map(v=>v.id)}))`, true);
  assert.deepEqual(audit.violations, []);
  checks[viewport] = { projection, inspector, alerts, replay, audit };
  const shot = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/e2e-${viewport}.png`, Buffer.from(shot.data, 'base64'));
}

const hit = path => requests.filter(u => u.includes(path)).length;
const real = { health: hit('/api/health'), windows: hit('/api/metrics/windows'), provenance: hit('/api/provenance'), classification: hit('/api/classification'), anomalies: hit('/api/metrics/anomalies'), demo: hit('/demo.json'), manifest: hit('/manifest.json') };
for (const [k, v] of Object.entries(real)) assert(v > 0, `${k} not requested`);
console.log(JSON.stringify({ base, checks, requests: real }, null, 1));
ws.close();
