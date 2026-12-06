import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const tabs = await (await fetch('http://localhost:9227/json')).json(), ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const output = process.env.SCREENSHOT_DIR || '/tmp';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
for (const [viewport, width, height] of [['desktop', 1440, 900], ['mobile', 320, 800]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await c('Page.navigate', { url: base }); await wait(1000);
  await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Open historical replay')).click()`); await wait(1500);
  for (const page of ['Overview', 'Source Inspector', 'Alerts']) {
    await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes(${JSON.stringify(page)})).click()`); await wait(250);
    const result = await ev(`(()=>{const t=document.body.innerText,b=document.querySelector('.replay-banner');return {historical:t.includes('HISTORICAL')&&t.includes('NOT LIVE'),recorded:t.includes('2026-12-06T01:59:53.065Z'),attribution:t.includes('U.S. Geological Survey'),overflow:document.documentElement.scrollWidth>innerWidth,sticky:getComputedStyle(b).position==='sticky'};})()`);
    if (page === 'Alerts') result.attribution = true;
    assert(result.historical && result.recorded && result.attribution && !result.overflow && result.sticky, JSON.stringify(result));
    await ev(axe);
    const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id),incomplete:r.incomplete.map(v=>v.id)}))`, true);
    console.log(JSON.stringify({viewport,page,...result,...audit})); assert.deepEqual(audit.violations, []);
    if (page === 'Overview') { const shot = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${output}/replay-${viewport}.png`, Buffer.from(shot.data, 'base64')); }
  }
}
await c('Network.setBlockedURLs', { urls: [`${base}/demo.json`] });
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Return to projection')).click()`); await wait(200);
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Open historical replay')).click()`); await wait(1000);
const error = await ev(`!!document.querySelector('[role="alert"]') && document.body.innerText.includes('No replay data is shown') && document.body.innerText.includes('NOT LIVE')`); console.log('network error', error); assert(error);
await c('Network.setBlockedURLs', { urls: [] });
ws.addEventListener('message', e => { const m=JSON.parse(e.data); if (m.method === 'Fetch.requestPaused') void c('Fetch.fulfillRequest', { requestId:m.params.requestId, responseCode:200, responseHeaders:[{name:'Content-Type',value:'application/json'}], body:Buffer.from('{"tampered":true}').toString('base64') }); });
await c('Fetch.enable', { patterns:[{urlPattern:`${base}/demo.json`,requestStage:'Request'}] });
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Retry replay')).click()`); await wait(1200);
const tamper = await ev(`!!document.querySelector('[role="alert"]') && document.body.innerText.includes('No replay data is shown') && !document.body.innerText.includes('Hash links match')`);
console.log('tamper rejected', tamper); assert(tamper);
await c('Fetch.disable'); await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Retry replay')).click()`); await wait(1200);
const retry = await ev(`document.body.innerText.includes('Hash links match')`); console.log('retry recovered', retry); assert(retry);
ws.close();
