import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const tabs = await (await fetch('http://localhost:9227/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const output = process.env.SCREENSHOT_DIR || '/tmp';
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
for (const [name, width, height] of [['desktop', 1440, 900], ['mobile', 320, 800]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await c('Page.navigate', { url: 'http://localhost:5173' }); await wait(1800);
  for (const page of ['Source Inspector', 'Alerts']) {
    await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes(${JSON.stringify(page)})).click()`); await wait(1200);
    const text = await ev('document.body.innerText');
    const expected = page === 'Source Inspector' ? ['UNKNOWN', 'Instantaneous sample', 'uncalibrated'] : ['FLAGGED', 'UNSCORED', 'not persisted alerts'];
    assert(expected.every(s => text.includes(s)), `${name} ${page} missing expected text`);
    const overflow = await ev('document.documentElement.scrollWidth > innerWidth'); assert.equal(overflow, false);
    await ev(axe); const result = await ev(`axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id),incomplete:r.incomplete.map(v=>v.id)}))`, true);
    console.log(JSON.stringify({ viewport: name, page, expected: true, overflow, ...result })); assert.deepEqual(result.violations, []);
    const { data } = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${output}/phase-c-${name}-${page.replaceAll(' ', '-')}.png`, Buffer.from(data, 'base64'));
  }
  await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes('Source Inspector')).click()`); await wait(200);
  await ev(`(()=>{const s=document.querySelector('#api-source');s.value='usgs.earthquake.summary';s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await wait(1200);
  const usgs = await ev(`document.body.innerText.includes('Poll state: unknown') && document.body.innerText.includes('Historical loss and upstream completeness are unknown')`);
  console.log(name, 'usgs unknown', usgs); assert(usgs);
}
await c('Network.setBlockedURLs', { urls: ['*://localhost:5173/api/classification*'] });
await ev(`(()=>{const s=document.querySelector('#api-source');s.value='upload.csv';s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await wait(1200);
const error = await ev(`!!document.querySelector('[role="alert"]') && document.body.innerText.includes('Could not load this observation')`);
console.log('classification error alert', error); assert(error);
await c('Network.setBlockedURLs', { urls: [] });
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Retry').click()`); await wait(1200);
const recovered = await ev(`document.body.innerText.includes('Instantaneous sample')`); console.log('classification retry', recovered); assert(recovered);
ws.close();
