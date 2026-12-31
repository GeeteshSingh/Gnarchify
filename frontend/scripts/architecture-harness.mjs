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
const keyTab = async (shift = false) => {
  const mod = shift ? 8 : 0;
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: mod });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9, modifiers: mod });
};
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

const setNum = (labelText, value) => ev(`(() => {
  const lab = [...document.querySelectorAll('label.field-label')].find(l => l.textContent.trim().startsWith(${JSON.stringify(labelText)}));
  if (!lab) throw new Error('field not found: ${labelText}');
  const input = lab.querySelector('input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.value;
})()`);

const validate = async () => { await ev(`(() => { const b = document.querySelector('form.checker-form button[type=submit]'); b.click(); return true; })()`); await wait(120); };

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await setViewport(1440, 1000);
await c('Page.navigate', { url: `${base}/?run=${Date.now()}#playground/architecture` });
await wait(1200);
await setTheme('light');
await wait(200);

// 1. The checker is reachable from the playground navigation.
const heading = await ev(`document.querySelector('h1')?.textContent?.trim()`);
assert.match(heading, /Architecture checker/i);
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
await ev(`document.querySelector('#cw-panel-findings').scrollIntoView()`); await wait(120);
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

// 6b. A passing rule states what passed: rule id, ruleset version and measured facts.
await clickStarter('Kafka and Spark');
await wait(150);
const outcome = await ev(`(() => {
  const d = [...document.querySelectorAll('details.finding')].find(x => x.dataset.rule === 'ARCH-001');
  d.open = true;
  return { status: d.dataset.status, outcome: d.querySelector('.finding-outcome')?.textContent.trim() ?? null };
})()`);
assert.equal(outcome.status, 'passed');
assert.match(outcome.outcome, /^Outcome: ARCH-001 satisfied on ruleset v1:/);
assert.match(outcome.outcome, /Checkpointing yes/);
transcript.push({ step: 'passing-outcome', ...outcome });

// 6c. The ruleset version shown comes from the rules JSON, not a hardcoded string.
const rulesDoc = JSON.parse(await readFile(new URL('../src/playground/architecture-rules.v1.json', import.meta.url), 'utf8'));
const versionText = await ev(`document.querySelector('.cw-actions [role=status]')?.textContent.trim()`);
assert.ok(versionText.startsWith(`Rules ${rulesDoc.version}`), `version from data: ${versionText}`);
transcript.push({ step: 'ruleset-version', versionText, dataVersion: rulesDoc.version });

// 6c1. ARCH-007 passing text is identical in every rendering path it appears in.
await clickStarter('Bounded CSV batch');
await wait(150);
const arch007Paths = await ev(`(() => {
  const d = [...document.querySelectorAll('details.finding')].find(x => x.dataset.rule === 'ARCH-007');
  d.open = true;
  const detail = (d.querySelector('.finding-outcome')?.textContent ?? '').replace(/^\\s*Outcome:\\s*/, '').trim();
  const summary = d.querySelector('summary .finding-title').textContent.replace(/\\s+/g, ' ').trim();
  const passed = [...document.querySelectorAll('.result-col ul.bullets li')].map(li => li.textContent.trim()).find(t => t.includes('ARCH-007'));
  return { status: d.dataset.status, detail, summary, passed };
})()`);
assert.equal(arch007Paths.status, 'passed', 'bounded batch with a file buffer passes ARCH-007');
for (const key of ['detail', 'summary', 'passed']) {
  assert.match(arch007Paths[key] ?? '', /ARCH-007 satisfied on ruleset v1:/, `ARCH-007 ${key} names the rule id and ruleset version`);
  assert.match(arch007Paths[key] ?? '', /Buffering strategy file/, `ARCH-007 ${key} carries the measured fact`);
}
assert.equal(arch007Paths.detail, arch007Paths.summary, 'ARCH-007 text is identical in the findings list summary and the expanded detail');
assert.equal(arch007Paths.detail, arch007Paths.passed, 'ARCH-007 text is identical in the expanded detail and the passed verdict block');
transcript.push({ step: 'arch007-passing-paths', ...arch007Paths });

// 6c2. Every architecture preset loads, validates and renders its own facts, never a stale result.
const presets = [
  ['Bounded CSV batch', 'bounded_batch', 'file', 'passed'],
  ['Continuous SSE', 'streaming', 'kafka', 'not_applicable'],
  ['Polling API', 'micro_batch', 'file', 'not_applicable'],
  ['in-memory', 'streaming', 'in_memory', 'not_applicable'],
];
for (const [label, workload, buffering, expected] of presets) {
  await clickStarter(label);
  await wait(120);
  await validate();
  await wait(120);
  const preset = await ev(`(() => {
    const counts = [...document.querySelectorAll('.result-counts .count-chip strong')].map(s => Number(s.textContent));
    const groups = document.querySelectorAll('.finding-group').length;
    const d = [...document.querySelectorAll('details.finding')].find(x => x.dataset.rule === 'ARCH-007');
    const rows = [...d.querySelectorAll('.values-used tbody tr')].map(tr => ({ key: tr.querySelector('th').textContent.trim(), value: tr.querySelector('td').textContent.trim() }));
    return { total: counts.reduce((a, b) => a + b, 0), groups, status: d.dataset.status, outcome: d.querySelector('.finding-outcome')?.textContent.trim() ?? '', rows };
  })()`);
  assert.equal(preset.total, rulesDoc.rules.length, `${label}: every rule renders a count so nothing is empty`);
  assert.ok(preset.groups > 0, `${label}: findings groups render`);
  assert.equal(preset.status, expected, `${label}: ARCH-007 status comes from this preset`);
  assert.equal(preset.rows.find(r => r.key === 'Workload')?.value, workload, `${label}: ARCH-007 workload fact is this preset's, not a stale one`);
  assert.equal(preset.rows.find(r => r.key === 'Buffering strategy')?.value, buffering, `${label}: ARCH-007 buffering fact is this preset's, not a stale one`);
  assert.ok(preset.outcome.includes('ARCH-007'), `${label}: ARCH-007 outcome names the rule`);
  transcript.push({ step: 'preset-isolation', label, ...preset });
}
// Restore the spark starter the later checks assume before they change inputs.
await clickStarter('Continuous SSE');
await wait(120);

// 6d. An invalid rate gets inline feedback and never yields a clamped result.
await setNum('Estimated event rate', '-5');
await validate();
const invalid = await ev(`(() => {
  const lab = [...document.querySelectorAll('label.field-label')].find(l => l.textContent.trim().startsWith('Estimated event rate'));
  const input = lab.querySelector('input');
  return {
    value: input.value,
    ariaInvalid: input.getAttribute('aria-invalid'),
    error: lab.querySelector('.field-error')?.textContent.trim() ?? null,
    estimates: [...document.querySelectorAll('.estimates .estimate')].map(e => e.innerText.replace(/\\n/g, ' | ')),
  };
})()`);
assert.equal(invalid.error !== null, true, 'inline error is shown for an invalid rate');
assert.equal(invalid.ariaInvalid, 'true', 'the field is marked invalid');
assert.equal(invalid.value, '-5', 'the invalid text is not rewritten to a clamped value');
assert.ok(!invalid.estimates.some(e => /0\.00 B\/s/.test(e)), 'no clamped throughput is shown');
assert.equal(await statusOf('ARCH-008'), 'insufficient_information', 'rules needing the rate are not evaluated');
transcript.push({ step: 'invalid-rate', ...invalid });

// 6e. A bounded batch without a time basis blocks volume projection and asks for one.
await clickStarter('Bounded CSV batch');
await wait(150);
await validate();
const blocked = await ev(`(() => ({
  estimates: [...document.querySelectorAll('.estimates .estimate')].map(e => e.innerText.replace(/\\n/g, ' | ')),
  ask: [...document.querySelectorAll('.estimate-assumption')].map(e => e.textContent.trim()).join(' '),
}))()`);
assert.ok(blocked.estimates.some(e => /Volume projection blocked/.test(e)), 'volume projection is blocked');
assert.ok(blocked.estimates.every(e => !/\/day|\/s\b/.test(e)), 'no rate or daily volume figure is shown');
assert.match(blocked.ask, /Advanced → Volume and retention/, 'inline explanation asks for a time basis');
transcript.push({ step: 'bounded-blocked', ...blocked });

// 6f. Supplying a total event count unblocks a measured batch volume.
await ev(`(() => { const t = document.querySelector('.cw-advanced-toggle'); if (t.getAttribute('aria-expanded') !== 'true') t.click(); return true; })()`);
await wait(80);
await setNum('Total events in the batch', '10000000');
await validate();
const unblocked = await ev(`(() => [...document.querySelectorAll('.estimates .estimate')].map(e => e.innerText.replace(/\\n/g, ' | ')))()`);
assert.ok(unblocked.some(e => /Volume per execution/.test(e)), 'volume per execution is shown once a time basis exists');
assert.ok(unblocked.some(e => /5\.12 GB/.test(e)), 'batch volume uses the supplied total events');
assert.ok(unblocked.every(e => !/\/day/.test(e)), 'no daily projection from a single batch');
transcript.push({ step: 'bounded-unblocked', estimates: unblocked });

// 7. Load the failing starter and capture it in both themes.
await clickStarter('in-memory buffering');
await wait(150);
const failCounts = await counts();
transcript.push({ step: 'starter', name: 'memory-stream', counts: failCounts });
assert.ok((failCounts['Error'] ?? 0) >= 2, 'failing starter raises at least two errors');
assert.ok((failCounts['Warning'] ?? 0) >= 1, 'failing starter raises warnings');
await ev(`window.scrollTo(0, 0)`); await wait(120);
await shot('arch-failing-light-1440');
await ev(`document.querySelector('#cw-panel-findings').scrollIntoView()`); await wait(120);
await shot('arch-failing-findings-light-1440');
await setTheme('dark');
await ev(`window.scrollTo(0, 0)`); await wait(150);
await shot('arch-failing-dark-1440');
await ev(`document.querySelector('#cw-panel-findings').scrollIntoView()`); await wait(120);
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

// 8b. Tabs and every input are keyboard operable with visible focus at 390.
await setTheme('light');
await ev(`(() => { document.querySelector('#cw-tab-config').click(); document.querySelector('#cw-tab-config').focus(); return true; })()`);
await wait(60);
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39 });
await wait(80);
const arrowTab = await ev(`({ id: document.activeElement?.id, selected: document.querySelector('.cw-tab[aria-selected="true"]')?.id })`);
assert.equal(arrowTab.id, 'cw-tab-diagram', 'ArrowRight moves focus to the next tab');
assert.equal(arrowTab.selected, 'cw-tab-diagram', 'ArrowRight activates the next tab');
await ev(`(() => { document.querySelector('#cw-tab-config').click(); document.querySelector('#cw-tab-config').focus(); return true; })()`);
await wait(60);
const focusSeen = [];
for (let i = 0; i < 90; i++) {
  await keyTab();
  const info = await ev(`(() => { const el = document.activeElement; if (!el) return null; const s = getComputedStyle(el); return { tag: el.tagName, id: el.id, type: el.getAttribute('type'), outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, label: (el.closest('label')?.textContent || '').trim().slice(0, 28) }; })()`);
  if (!info) break;
  focusSeen.push(info);
  if (i > 0 && info.id === 'cw-tab-config') break;
}
const seenInputs = focusSeen.filter(f => f.tag === 'INPUT');
const seenTabs = focusSeen.filter(f => f.id.startsWith('cw-tab'));
assert.ok(seenTabs.length >= 1, 'tabs are reachable by keyboard');
assert.ok(seenInputs.length >= 3, `inputs are reachable by keyboard: ${seenInputs.length}`);
const unfocused = seenInputs.filter(f => f.outlineStyle === 'none' || f.outlineWidth === '0px');
assert.equal(unfocused.length, 0, `every input shows a visible focus ring: ${JSON.stringify(unfocused)}`);
transcript.push({ step: 'keyboard-390', arrowTab, inputs: seenInputs.length, focusSeen: focusSeen.map(f => ({ tag: f.tag, id: f.id, label: f.label })) });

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
