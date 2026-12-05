import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const tabs = await (await fetch('http://localhost:9227/json')).json();
const socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
socket.addEventListener('message', event => { const m = JSON.parse(event.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const result = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.text);
  return result.result.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
await c('Page.enable'); await c('Runtime.enable');
let failures = 0;
for (const [viewport, width, height] of [['desktop', 1440, 900], ['mobile', 320, 800]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await c('Page.navigate', { url: 'http://localhost:5173' }); await wait(2000);
  for (const mode of ['projection', 'fixture']) {
    if (mode === 'fixture') { await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Open development fixtures')).click()`); await wait(200); }
    for (const page of ['Overview', 'Source Inspector', 'Alerts']) {
      await ev(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.includes(${JSON.stringify(page)})).click()`); await wait(200);
      await ev(axe);
      const result = await ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r=>({violations:r.violations.map(v=>({id:v.id,impact:v.impact,description:v.description,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:r.incomplete.map(v=>v.id),passes:r.passes.length}))`, true);
      console.log(JSON.stringify({ viewport, mode, page, ...result }));
      failures += result.violations.length;
    }
  }
}
await c('Page.navigate', { url: 'http://localhost:5173' }); await wait(1500);
const focus = [];
for (let i = 0; i < 5; i++) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  focus.push(await ev(`({name:document.activeElement.textContent.trim(),visible:document.activeElement.matches(':focus-visible'),outline:getComputedStyle(document.activeElement).outlineStyle})`));
}
console.log('keyboard focus', JSON.stringify(focus));
assert(focus.every(f => f.visible && f.outline !== 'none'));
assert(focus.some(f => f.name.includes('Alerts')));
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await wait(300);
const activated = await ev(`document.querySelector('h1').textContent`);
console.log('keyboard activated page', activated);
assert.equal(activated, 'Alerts');
for (const expected of ['Source Inspector', 'Overview']) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', modifiers: 8, windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(200);
  const heading = await ev(`document.querySelector('h1').textContent`);
  console.log('keyboard activated page', heading); assert.equal(heading, expected);
}
socket.close();
if (failures) { console.error(`axe violations: ${failures}`); process.exitCode = 1; }
