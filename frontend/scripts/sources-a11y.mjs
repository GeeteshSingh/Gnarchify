/**
 * axe + painted-contrast checks for the Data Sources workspace in both themes,
 * including the add form and the removal dialog. Painted text is measured with
 * fill for SVG and composited alpha, never with the inherited color alone.
 */
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5197'}`;
const apiBase = `http://127.0.0.1:${process.env.SOURCES_API_PORT || '8031'}`;
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const tabs = await (await fetch('http://localhost:9227/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const api = async (path, init) => { const res = await fetch(`${apiBase}${path}`, { ...init, headers: { 'Content-Type': 'application/json' } }); return res.json(); };

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => {
    for (let node = el; node; node = node.parentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      const parts = parse(bg);
      if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; let measured = 0; let min = null;
  for (const el of document.querySelectorAll('body *')) {
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    let fg = parse(style.color).slice(0, 3); let fgSource = 'color';
    if (el.ownerSVGElement) { const fill = style.fill; if (fill && fill !== 'none') { fg = parse(fill).slice(0, 3); fgSource = 'fill'; } }
    const bg = background(el);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    min = min === null ? ratio : Math.min(min, ratio);
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)), fgSource });
  }
  return { failures, measured, min: min === null ? null : Number(min.toFixed(2)) };
})()`;

await c('Page.enable'); await c('Runtime.enable');
await api('/_reset', { method: 'POST' });
const running = (await api('/sources', { method: 'POST', body: JSON.stringify({ kind: 'wikimedia.recentchange', config: { user_agent: 'LiveLens a11y (operator@example.test)' } }) })).source;
await api(`/sources/${running.id}/start`, { method: 'POST' });
await api('/sources', { method: 'POST', body: JSON.stringify({ kind: 'usgs.earthquake.summary', config: { endpoint: 'https://fail.example/feed', poll_interval_seconds: 60 } }) }).then(r => api(`/sources/${r.source.id}/validate`, { method: 'POST' }));

const cases = [];
for (const theme of ['light', 'dark']) {
  for (const [vp, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await c('Page.navigate', { url: `${ui}/#sources` }); await wait(1600);
    await ev(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Retry'); if(b) b.click(); return !!b;})()`); await wait(800);
    await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
    await wait(400);
    for (const state of ['workspace', 'add-form']) {
      if (state === 'add-form') {
        await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Add source').click()`);
        await wait(300);
      }
      const contrast = await ev(CONTRAST_PROBE);
      assert(contrast.measured > 0, `${theme} ${vp} ${state}: measured no painted text`);
      assert.deepEqual(contrast.failures, [], `${theme} ${vp} ${state}: painted contrast failures ${JSON.stringify(contrast.failures)}`);
      await ev(axeSource);
      const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
      assert.deepEqual(audit.violations, [], `${theme} ${vp} ${state}: axe ${JSON.stringify(audit.violations)}`);
      cases.push({ theme, viewport: vp, state, measured: contrast.measured, min: contrast.min, axeIncomplete: audit.incomplete });
      if (state === 'add-form') await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Close').click()`);
    }
    await ev(`document.querySelector('[data-source-id] [data-action="remove"]').click()`);
    await wait(300);
    const dialogContrast = await ev(CONTRAST_PROBE);
    assert.deepEqual(dialogContrast.failures, [], `${theme} ${vp} dialog: ${JSON.stringify(dialogContrast.failures)}`);
    await ev(axeSource);
    const dialogAudit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
    assert.deepEqual(dialogAudit.violations, [], `${theme} ${vp} dialog: axe ${JSON.stringify(dialogAudit.violations)}`);
    cases.push({ theme, viewport: vp, state: 'removal-dialog', measured: dialogContrast.measured, min: dialogContrast.min, axeIncomplete: dialogAudit.incomplete });
    await ev(`Array.from(document.querySelectorAll('[data-testid="remove-dialog"] button')).find(b=>b.textContent.trim()==='Cancel').click()`);
  }
}
console.log(JSON.stringify({ ok: true, cases: cases.length, results: cases }, null, 1));
ws.close();
