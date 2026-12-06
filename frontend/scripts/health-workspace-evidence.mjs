/**
 * GNAR-27 evidence: four operational states rendered from a real API, axe and painted-text
 * contrast in both themes at 1440x900 and 390x844. Writes screenshots plus a JSON summary.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const API = process.env.API_BASE || 'http://127.0.0.1:8099';
const base = process.env.FRONTEND_BASE || `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5190'}`;
const cdp = process.env.CDP_PORT || '9227';
const out = process.env.SCREENSHOT_DIR || 'evidence';
await mkdir(out, { recursive: true });

async function api(path, init) {
  const response = await fetch(`${API}${path}`, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...init });
  const text = await response.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  if (!response.ok) throw new Error(`API ${path} → ${response.status} ${text.slice(0, 200)}`);
  return body;
}
async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 500)); }
  throw new Error(`timed out: ${label}`);
}
const stateOf = async (id) => (await api('/sources')).sources.find(s => s.id === id)?.state;

const created = [];
let serial = 0;
async function create(config, kind = 'wikimedia.recentchange') {
  // Distinct user agents avoid the control plane deduplicating equal configs into one source.
  const body = await api('/sources', { method: 'POST', body: JSON.stringify({ kind, config: { ...config, user_agent: `${UA}-${++serial}` } }) });
  created.push(body.id); return body.id;
}
const UA = 'livelens-gnar27-evidence/1.0';
const GOOD = 'https://stream.wikimedia.org/v2/stream/recentchange';

const healthy = await create({ endpoint: GOOD, user_agent: UA });
await api(`/sources/${healthy}/start`, { method: 'POST' });
await waitFor(async () => (await stateOf(healthy)) === 'running', 45000, 'healthy running');

const inactive = await create({ endpoint: GOOD, user_agent: UA });
await api(`/sources/${inactive}/start`, { method: 'POST' });
await waitFor(async () => (await stateOf(inactive)) === 'running', 45000, 'inactive source running before pause');
await api(`/sources/${inactive}/pause`, { method: 'POST' });
await waitFor(async () => (await stateOf(inactive)) === 'paused', 15000, 'inactive paused');

const failedId = await create({ endpoint: 'https://example.com/not-a-stream', user_agent: UA });
await api(`/sources/${failedId}/start`, { method: 'POST' });
await waitFor(async () => (await stateOf(failedId)) === 'failed', 45000, 'failed state');

const degraded = await create({ endpoint: 'https://www.google.com:81/', user_agent: UA });
await api(`/sources/${degraded}/start`, { method: 'POST' });
await waitFor(async () => (await stateOf(degraded)) === 'connecting', 15000, 'connecting/degraded state');

// Sanity: the server really reports one of each.
const states = (await api('/sources')).sources.map(s => ({ id: s.id, state: s.state }));
console.log('server states', JSON.stringify(states));

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
await c('Page.enable'); await c('Runtime.enable');

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const svgSurface = el => {
    if (!el.ownerSVGElement) return null;
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node.tagName.toLowerCase() === 'g' && node.classList.contains('node')) {
        for (const child of node.children) { if (child.tagName.toLowerCase() === 'rect') { const fill = parse(getComputedStyle(child).fill); if (fill.length >= 3) return fill.slice(0, 3); } }
      }
      if (node.tagName.toLowerCase() === 'svg') {
        for (let host = node.parentElement; host; host = host.parentElement) { const bg = parse(getComputedStyle(host).backgroundColor); if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3); }
        return null;
      }
    }
    return null;
  };
  const background = el => {
    const painted = svgSurface(el); if (painted) return painted;
    for (let node = el; node; node = node.parentElement) { const bg = getComputedStyle(node).backgroundColor; const parts = parse(bg); if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0, 3); }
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
    let fg = parse(style.color).slice(0, 3); let fgSource = 'color';
    if (el.ownerSVGElement) { const fill = style.fill; if (fill && fill !== 'none') { fg = parse(fill).slice(0, 3); fgSource = 'fill'; } }
    const bg = background(el);
    if (fgSource === 'fill') { const alpha = (parse(style.fill)[3] ?? 1) * (Number(style.fillOpacity ?? 1)); if (alpha < 1) fg = fg.map((v, i) => v * alpha + bg[i] * (1 - alpha)); }
    const l1 = lum(fg), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

const summary = [];
for (const theme of ['light', 'dark']) {
  for (const [vp, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await c('Page.navigate', { url: `${base}/#pipeline` });
    await wait(700);
    await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
    await wait(3200);
    const text = await ev('document.body.innerText');
    for (const word of ['Running', 'Connecting', 'Failed', 'Paused', 'Not measured']) assert.ok(text.includes(word), `${theme} ${vp}: missing "${word}"`);
    const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    const file = `${out}/gnar27_workspace_${theme}_${vp.replace('x', '_')}.png`;
    await writeFile(file, Buffer.from(data, 'base64'));

    await ev(axeSource);
    const axe = await ev(`(async () => { const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa'] } }); return { violations: r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), incomplete: r.incomplete.map(i => i.id) }; })()`, true);
    const contrast = await ev(CONTRAST_PROBE);
    assert.equal(axe.violations.length, 0, `${theme} ${vp}: axe violations ${JSON.stringify(axe.violations)}`);
    assert.equal(contrast.failures.length, 0, `${theme} ${vp}: contrast failures ${JSON.stringify(contrast.failures)}`);
    summary.push({ theme, viewport: vp, screenshot: file, axeViolations: axe.violations.length, contrastMeasured: contrast.measured, contrastFailures: contrast.failures.length });
    console.log(JSON.stringify(summary.at(-1)));
  }
}

await writeFile(`${out}/gnar27_workspace_evidence.json`, JSON.stringify({ generatedAt: new Date().toISOString(), states, summary }, null, 2));
for (const sourceId of created) { await api(`/sources/${sourceId}/disconnect`, { method: 'POST' }).catch(() => {}); await api(`/sources/${sourceId}`, { method: 'DELETE' }).catch(() => {}); }
ws.close();
console.log('evidence complete');
