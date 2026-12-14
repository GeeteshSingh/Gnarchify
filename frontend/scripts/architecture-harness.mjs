/**
 * Browser harness for the architecture feasibility checker (Journey B).
 *
 * Drives a real Chrome over CDP against the Vite dev server. No backend is needed; the
 * checker is static and evaluates locally. Verifies: load a starter, modify the workload,
 * validate, inspect one finding, modify again, re-run and see the updated result; a
 * passing and a failing design; keyboard operability; zero horizontal overflow at 390;
 * axe 0 and painted-surface contrast 0 in both themes at 1440 and 390.
 *
 * Writes screenshots and a JSON transcript to SCREENSHOT_DIR.
 */
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdp = process.env.CHROME_DEVTOOLS || '9511';
const out = process.env.SCREENSHOT_DIR || '/tmp';
const transcript = [];

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const requests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const shot = async name => { const { data } = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(data, 'base64')); transcript.push({ step: 'screenshot', name }); };

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => {
    for (let node = el; node; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const fg = parse(style.color).slice(0, 3);
    const bg = background(el);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

const setTheme = theme => ev(`(() => { document.documentElement.dataset.theme = '${theme}'; localStorage.setItem('livelens.theme', '${theme}'); return true; })()`);
const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });

const counts = () => ev(`(() => {
  const map = {};
  for (const chip of document.querySelectorAll('.result-counts .count-chip')) {
    const n = Number(chip.querySelector('strong').textContent);
    const label = chip.textContent.replace(/^\\d+/, '').trim();
    map[label] = n;
  }
  return map;
})()`);

const statusOf = id => ev(`(() => {
  const d = [...document.querySelectorAll('details.finding')].find(x => x.querySelector('.finding-id').textContent.trim() === '${id}');
  return d ? d.dataset.status : null;
})()`);

const clickStarter = label => ev(`(() => {
  const s = [...document.querySelectorAll('button.starter')].find(b => b.querySelector('.starter-label').textContent.includes(${JSON.stringify(label)}));
  if (!s) throw new Error('starter not found: ${label}');
  s.click();
  return true;
})()`);

const setSelect = (labelText, value) => ev(`(() => {
  const lab = [...document.querySelectorAll('label.field-label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
  if (!lab) throw new Error('field not found: ${labelText}');
  const sel = lab.querySelector('select');
  sel.value = ${JSON.stringify(value)};
  sel.dispatchEvent(new Event('change', { bubbles: true }));
  return sel.value;
})()`);

const validate = async () => { await ev(`(() => { const b = document.querySelector('form.checker-form button[type=submit]'); b.click(); return true; })()`); await wait(120); };

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await setViewport(1440, 1000);
await c('Page.navigate', { url: `${base}/#playground/architecture` });
await wait(1200);
await setTheme('light');
await wait(200);

// 1. The checker is reachable from the playground navigation.
const heading = await ev(`document.querySelector('h1')?.textContent?.trim()`);
assert.match(heading, /Check a design against published engineering guidance/i);
transcript.push({ step: 'load', heading, url: '#playground/architecture' });

// 2. Load the passing starter.
await clickStarter('Kafka and Spark');
await wait(150);
let passCounts = await counts();
transcript.push({ step: 'starter', name: 'sse-kafka-spark', counts: passCounts });
assert.equal(passCounts['Error'], 0, 'passing starter has no errors');
assert.equal(passCounts['Warning'], 0, 'passing starter has no warnings');
assert.equal(await statusOf('ARCH-001'), 'passed', 'ARCH-001 passes when checkpointed');
await ev(`window.scrollTo(0, 0)`); await wait(120);
await shot('arch-passing-light-1440');
await ev(`document.querySelector('.checker-result').scrollIntoView()`); await wait(120);
await shot('arch-passing-findings-light-1440');
await ev(`window.scrollTo(0, 0)`); await wait(80);

// 3. Modify the workload and validate: a Kafka bounded batch now warns.
await setSelect('Workload', 'bounded_batch');
await validate();
let modified = await counts();
transcript.push({ step: 'modify+validate', change: 'workload=bounded_batch', counts: modified });
assert.equal(await statusOf('ARCH-007'), 'warning', 'Kafka for a bounded batch warns after change');

// 4. Inspect the finding: expand it and confirm the correction is shown.
const opened = await ev(`(() => {
  const d = [...document.querySelectorAll('details.finding')].find(x => x.querySelector('.finding-id').textContent.trim() === 'ARCH-007');
  d.open = true;
  return d.open && d.querySelector('.finding-body').textContent.includes('Recommended correction');
})()`);
assert.equal(opened, true, 'finding expands to show why and the correction');
transcript.push({ step: 'inspect-finding', id: 'ARCH-007', expanded: opened });
await ev(`window.scrollTo(0, 0)`); await wait(100);
await shot('arch-modified-warning-light-1440');
await ev(`document.querySelector('details.finding[data-status="warning"]')?.scrollIntoView({ block: 'center' })`); await wait(100);
await shot('arch-modified-warning-open-light-1440');

// 5. Modify again (file buffer) and re-run: the warning clears.
await setSelect('Buffering strategy', 'file');
await validate();
const rechecked = await counts();
assert.equal(await statusOf('ARCH-007'), 'passed', 'Kafka warning clears after switching buffering to file');
transcript.push({ step: 'modify+rerun', change: 'buffering=file', counts: rechecked, arch007: 'passed' });

// 6. Keyboard: focus a finding summary and expand it with Enter.
const keyboard = await ev(`(() => {
  const d = document.querySelector('details.finding');
  const s = d.querySelector('summary');
  s.focus();
  return document.activeElement === s;
})()`);
assert.equal(keyboard, true, 'finding summary is focusable');
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
await wait(80);
let toggled = await ev(`document.querySelector('details.finding').open`);
if (!toggled) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32, text: ' ' });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
  await wait(80);
  toggled = await ev(`document.querySelector('details.finding').open`);
  transcript.push({ step: 'keyboard', activatedWith: 'Space' });
} else {
  transcript.push({ step: 'keyboard', activatedWith: 'Enter' });
}
assert.equal(toggled, true, 'keyboard expands the focused finding');

// 7. Load the failing starter and capture it in both themes.
await clickStarter('in-memory buffering');
await wait(150);
const failCounts = await counts();
transcript.push({ step: 'starter', name: 'memory-stream', counts: failCounts });
assert.ok((failCounts['Error'] ?? 0) >= 2, 'failing starter raises at least two errors');
assert.ok((failCounts['Warning'] ?? 0) >= 1, 'failing starter raises warnings');
await ev(`window.scrollTo(0, 0)`); await wait(120);
await shot('arch-failing-light-1440');
await ev(`document.querySelector('.checker-result').scrollIntoView()`); await wait(120);
await shot('arch-failing-findings-light-1440');
await setTheme('dark');
await ev(`window.scrollTo(0, 0)`); await wait(150);
await shot('arch-failing-dark-1440');
await ev(`document.querySelector('.checker-result').scrollIntoView()`); await wait(120);
await shot('arch-failing-findings-dark-1440');

// 8. Failing starter at 390 (light and dark), no horizontal overflow.
await setViewport(390, 844);
await setTheme('light');
await wait(200);
const overflow390 = await ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
assert.equal(overflow390, true, 'no horizontal overflow at 390');
await ev(`window.scrollTo(0, 0)`); await wait(100);
await shot('arch-failing-light-390');
await setTheme('dark'); await ev(`window.scrollTo(0, 0)`); await wait(150); await shot('arch-failing-dark-390');

// 9. Accessibility matrix: axe 0 and painted contrast 0 at 1440 and 390 in both themes.
const a11y = [];
for (const [w, h] of [[1440, 1000], [390, 844]]) {
  await setViewport(w, h);
  for (const theme of ['light', 'dark']) {
    await setTheme(theme); await wait(180);
    await ev(`${axeSource}`);
    const result = await ev(`(async () => await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }))()`, true);
    const contrast = await ev(CONTRAST_PROBE);
    a11y.push({ width: w, theme, axe: result.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), contrastFailures: contrast.failures, measured: contrast.measured });
    assert.equal(result.violations.length, 0, `axe 0 at ${w}/${theme}: ${JSON.stringify(result.violations.map(v => v.id))}`);
    assert.equal(contrast.failures.length, 0, `painted contrast 0 at ${w}/${theme}: ${JSON.stringify(contrast.failures)}`);
  }
}

// 10. The page must not call the backend.
const apiCalls = requests.filter(u => /\/api\//.test(u));
assert.equal(apiCalls.length, 0, `no backend calls: ${apiCalls.join(', ')}`);

await writeFile(`${out}/architecture-harness.json`, JSON.stringify({ transcript, failCounts, passCounts, a11y, apiCalls }, null, 2));
console.log('OK — Journey B, keyboard, overflow, axe 0, painted contrast 0 at 1440 and 390, both themes');
console.log(JSON.stringify({ passCounts, failCounts, a11y: a11y.map(a => ({ ...a, contrastFailures: a.contrastFailures.length })) }, null, 2));
ws.close();
