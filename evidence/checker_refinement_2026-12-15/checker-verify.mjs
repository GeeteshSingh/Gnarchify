import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';

const UI = 'http://127.0.0.1:5311';
const CDP = 'http://127.0.0.1:9391';
const OUT = process.env.OUT || '/tmp/gnar45-shots';
await mkdir(OUT, { recursive: true });

const tabs = await (await fetch(`${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile('/home/geeteshsingh/.capy/work/wt-GNAR-45/frontend/node_modules/axe-core/axe.min.js', 'utf8');
let violations;
const shot = async name => { const png = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${OUT}/${name}.png`, Buffer.from(png.data, 'base64')); };

const CONTRAST = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const ch = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
  const bg = el => { for (let n = el; n; n = n.parentElement) { const p = parse(getComputedStyle(n).backgroundColor); if (p.length >= 3 && (p[3] === undefined || p[3] > 0.95)) return p.slice(0,3); } return [255,255,255]; };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title','desc','style','script'].includes(el.tagName.toLowerCase())) continue;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || s.opacity === '0') continue;
    const size = parseFloat(s.fontSize); const weight = Number(s.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    let fg = parse(s.color).slice(0,3); let b = bg(el);
    if (el.ownerSVGElement) { const fill = s.fill; if (fill && fill !== 'none') fg = parse(fill).slice(0,3); for (let h = el.parentElement; h; h = h.parentElement) { const p = parse(getComputedStyle(h).backgroundColor); if (p.length >= 3 && (p[3] === undefined || p[3] > 0.95)) { b = p.slice(0,3); break; } } }
    const l1 = lum(fg), l2 = lum(b); const ratio = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
    measured++; if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0,40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

async function open(theme = 'light', width = 1440, height = width < 500 ? 844 : 900) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${UI}/?h=${Date.now()}#playground/architecture` });
  await wait(400);
  await ev(`(()=>{try{localStorage.setItem('livelens.theme',${JSON.stringify(theme)});}catch(e){}document.documentElement.dataset.theme=${JSON.stringify(theme)};return true;})()`);
  await wait(800);
}

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

// 1. Desktop: three panes visible, tabs hidden.
await open('light', 1440);
assert.equal(await ev(`document.querySelector('h1')?.textContent?.trim()`), 'Architecture checker');
const desk = await ev(`(() => {
  const tabs = document.querySelector('.cw-tabs');
  return {
    tabsDisplay: getComputedStyle(tabs).display,
    panes: [...document.querySelectorAll('.cw-grid > .cw-col')].map(el => getComputedStyle(el).display),
    advancedDefault: document.querySelector('.cw-advanced-toggle')?.getAttribute('aria-expanded'),
    basicLegend: [...document.querySelectorAll('.checker-form fieldset legend')].map(l => l.textContent.trim()),
  };
})()`);
assert.equal(desk.tabsDisplay, 'none', 'mobile tabs hidden on desktop');
assert.ok(desk.panes.every(d => d !== 'none'), 'all three panes visible on desktop');
assert.equal(desk.advancedDefault, 'false', 'Advanced collapsed by default');
console.log('desktop', desk);

// 2. axe + contrast desktop light.
await ev(axeSource);
violations = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(violations, [], `axe light 1440 ${JSON.stringify(violations)}`);
let contrast = await ev(CONTRAST); assert.deepEqual(contrast.failures, [], `contrast light 1440`);
await shot('checker-basic-light-1440');

// 3. Load starter, expand finding, assert engine values appear.
await ev(`(() => { const s=[...document.querySelectorAll('button.starter')].find(b=>b.querySelector('.starter-label').textContent.includes('in-memory buffering')); s.click(); return true; })()`);
await wait(120);
const finding = await ev(`(() => {
  const d = [...document.querySelectorAll('details.finding')].find(x => x.querySelector('.finding-id')?.textContent.trim() === 'ARCH-001');
  if (!d) return null;
  d.open = true;
  const rows = [...d.querySelectorAll('.values-used tbody tr')].map(tr => [tr.querySelector('th')?.textContent.trim(), tr.querySelector('td')?.textContent.trim()]);
  return { status: d.dataset.status, rows, bodyText: d.querySelector('.finding-body')?.textContent ?? '', correction: d.querySelector('.finding-body')?.textContent.includes('Recommended correction') };
})()`);
assert.ok(finding, 'ARCH-001 present');
assert.equal(finding.correction, true, 'expanded finding shows recommended correction');
const flat = finding.rows.flat().join(' | ');
assert.ok(/streaming/.test(flat), `engine produced workload value missing: ${flat}`);
assert.ok(/python_consumer/.test(flat), `engine produced engine value missing: ${flat}`);
console.log('finding', { status: finding.status, rows: finding.rows });
await shot('checker-findings-expanded-light-1440');

// 4. Advanced persistence.
await ev(`document.querySelector('.cw-advanced-toggle').click()`);
await wait(80);
assert.equal(await ev(`document.querySelector('.cw-advanced-toggle').getAttribute('aria-expanded')`), 'true');
assert.equal(await ev(`localStorage.getItem('livelens.checker.advanced')`), 'open');
await shot('checker-advanced-light-1440');
await open('light', 1440);
assert.equal(await ev(`document.querySelector('.cw-advanced-toggle').getAttribute('aria-expanded')`), 'true', 'Advanced state remembered across reload');
await ev(`localStorage.setItem('livelens.checker.advanced','closed')`);

// 5. Mobile: tab navigation keyboard operable, one pane at a time.
await open('light', 390);
const mobile = await ev(`(() => {
  const tabs = document.querySelector('.cw-tabs');
  return { tabsDisplay: getComputedStyle(tabs).display, visiblePanes: [...document.querySelectorAll('.cw-grid > .cw-col')].filter(el => getComputedStyle(el).display !== 'none').map(el => el.id), selected: document.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim() };
})()`);
assert.equal(mobile.tabsDisplay, 'flex', 'tabs shown on mobile');
assert.deepEqual(mobile.visiblePanes, ['cw-panel-config'], 'only Configure pane on mobile');
assert.equal(mobile.selected, 'Configure');
// keyboard: ArrowRight twice -> Findings
await ev(`document.getElementById('cw-tab-config').focus()`);
for (let i = 0; i < 2; i++) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
  await wait(80);
}
const afterKeys = await ev(`({ selected: document.querySelector('[role=tab][aria-selected=true]')?.textContent?.trim(), focused: document.activeElement?.id, visible: [...document.querySelectorAll('.cw-grid > .cw-col')].filter(el => getComputedStyle(el).display !== 'none').map(el => el.id) })`);
assert.equal(afterKeys.selected, 'Findings', `keyboard tab selection ${JSON.stringify(afterKeys)}`);
assert.equal(afterKeys.focused, 'cw-tab-findings');
assert.deepEqual(afterKeys.visible, ['cw-panel-findings']);
await shot('checker-mobile-findings-light-390');
await ev(`document.getElementById('cw-tab-config').click()`); await wait(80);
await shot('checker-mobile-config-light-390');
await ev(`document.getElementById('cw-tab-diagram').click()`); await wait(80);
await shot('checker-mobile-architecture-light-390');

// 6. Mobile dark + overflow + axe + contrast.
await ev(`document.documentElement.dataset.theme='dark'; localStorage.setItem('livelens.theme','dark')`); await wait(120);
let overflow = await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
assert.equal(overflow, true, 'no horizontal overflow at 390 light/dark');
await ev(axeSource);
violations = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(violations, [], `axe dark 390 ${JSON.stringify(violations)}`);
contrast = await ev(CONTRAST); assert.deepEqual(contrast.failures, [], `contrast dark 390 ${JSON.stringify(contrast.failures.slice(0,4))}`);
await ev(`document.getElementById('cw-tab-findings').click()`); await wait(80);
await shot('checker-mobile-findings-dark-390');

// 7. Desktop dark.
await open('dark', 1440);
await ev(axeSource);
await ev(axeSource);
violations = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>v.id))`, true);
assert.deepEqual(violations, [], `axe dark 1440 ${JSON.stringify(violations)}`);
contrast = await ev(CONTRAST); assert.deepEqual(contrast.failures, [], `contrast dark 1440 ${JSON.stringify(contrast.failures.slice(0,4))}`);
await shot('checker-basic-dark-1440');

console.log(JSON.stringify({ ok: true, out: OUT }));
ws.close();
