import assert from 'node:assert/strict';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
const UI = 'http://127.0.0.1:5312', CDP = 'http://127.0.0.1:9391';
const OUT = '/tmp/gnar45-shots'; await mkdir(OUT, { recursive: true });
const tabs = await (await fetch(`${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile('/home/geeteshsingh/.capy/work/wt-GNAR-45/frontend/node_modules/axe-core/axe.min.js', 'utf8');
const shot = async name => { const png = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${OUT}/${name}.png`, Buffer.from(png.data, 'base64')); };
const CONTRAST = (await readFile('/tmp/verify45.mjs', 'utf8')).match(/const CONTRAST = `([\s\S]*?)`;/)[1];
const contrastExpr = CONTRAST;

async function open(theme, width, height = width < 500 ? 844 : 900) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${UI}/?h=${Date.now()}#home` }); await wait(500);
  await ev(`(()=>{try{localStorage.setItem('livelens.theme',${JSON.stringify(theme)});}catch(e){}document.documentElement.dataset.theme=${JSON.stringify(theme)};return true;})()`);
  await wait(1400);
}
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

await open('light', 1440);
const cond = await ev(`(() => ({ condition: document.querySelector('[data-testid=overview-condition]')?.textContent?.trim() ?? null, variant: document.querySelector('.home')?.dataset.variant, action: document.querySelector('[data-testid=overview-primary]')?.textContent?.trim() ?? null }))()`);
assert.ok(cond.condition && cond.condition.length > 8, `condition line missing: ${JSON.stringify(cond)}`);
assert.equal(cond.variant, 'active');
assert.ok(cond.action, 'next action present');
console.log('condition', cond);
await shot('home-overview-light-1440');
await ev(axeSource);
let v = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(v, [], `axe home light 1440 ${JSON.stringify(v)}`);
let cc = await ev(contrastExpr); assert.deepEqual(cc.failures, [], `contrast home light 1440 ${JSON.stringify(cc.failures.slice(0,4))}`);

await open('dark', 1440);
await ev(axeSource);
v = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(v, [], `axe home dark 1440 ${JSON.stringify(v)}`);
cc = await ev(contrastExpr); assert.deepEqual(cc.failures, [], `contrast home dark 1440 ${JSON.stringify(cc.failures.slice(0,4))}`);
await shot('home-overview-dark-1440');

await open('light', 390);
const order = await ev(`(() => {
  const top = sel => { const el = document.querySelector(sel); return el ? Math.round(el.getBoundingClientRect().top) : null; };
  return { action: top('[data-priority=action]'), attention: top('[data-priority=attention]'), sources: top('.home-sources, [data-priority=action] ~ * .home-sources') ?? null, firstPanel: top('.stack.home > .panel') };
})()`);
// action must be above the Sources per-source detail and above the long attention list
const actionTop = await ev(`Math.round(document.querySelector('[data-priority=action]').getBoundingClientRect().top)`);
const attentionTop = await ev(`Math.round(document.querySelector('[data-priority=attention]').getBoundingClientRect().top)`);
const sourcesTop = await ev(`(() => { const h=[...document.querySelectorAll('h2')].find(x=>x.textContent.trim()==='Sources'); return h ? Math.round(h.getBoundingClientRect().top) : null; })()`);
assert.ok(actionTop < attentionTop, `action ${actionTop} not before attention list ${attentionTop}`);
assert.ok(sourcesTop !== null && actionTop < sourcesTop, `action ${actionTop} not before sources ${sourcesTop}`);
console.log('mobile order', { actionTop, attentionTop, sourcesTop });
const overflow = await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`); assert.equal(overflow, true, 'no overflow 390');
await ev(axeSource);
v = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(v, [], `axe home light 390 ${JSON.stringify(v)}`);
cc = await ev(contrastExpr); assert.deepEqual(cc.failures, [], `contrast home light 390 ${JSON.stringify(cc.failures.slice(0,4))}`);
await shot('home-overview-light-390');
await open('dark', 390);
await ev(axeSource);
v = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(v, [], `axe home dark 390 ${JSON.stringify(v)}`);
cc = await ev(contrastExpr); assert.deepEqual(cc.failures, [], `contrast home dark 390 ${JSON.stringify(cc.failures.slice(0,4))}`);
await shot('home-overview-dark-390');
console.log(JSON.stringify({ ok: true }));
ws.close();
