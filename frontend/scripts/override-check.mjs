/**
 * End-to-end proof for the classification override UI: the POST body, the optimistic row that is
 * replaced by the API's answer, the 503 chain-invalid refusal, the read-only fallback when the
 * store is not advertised as writable, and axe across both appearances at desktop and mobile.
 *
 * Requires: the API on LIVELENS_API_PORT with LIVELENS_OVERRIDE_DB set, the frontend on
 * LIVELENS_FRONTEND_PORT, and headless Chrome on CDP_PORT. Every assertion states what must be
 * present, so a missing control fails the run instead of passing silently.
 */
import { writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5195'}`;
const api = `http://127.0.0.1:${process.env.LIVELENS_API_PORT || '8031'}`;
const cdp = process.env.CDP_PORT || '9228';
const out = process.env.SCREENSHOT_DIR || '/tmp';
const source = 'usgs.earthquake.summary';
await mkdir(out, { recursive: true });

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const events = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); return; }
  events.push(m);
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
const setInput = (selector, value) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing '+${JSON.stringify(selector)}); const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto,'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return el.value})()`);
const click = selector => ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('missing '+${JSON.stringify(selector)}); el.click(); return true})()`);
const historyOf = () => fetch(`${api}/classification/override?source=${encodeURIComponent(source)}`).then(r => r.json());

// The control is offered only where the API advertises a writable store. With LIVELENS_OVERRIDE_DB
// unset the API answers 503, and this run asserts that the form is gone and the panel says why.
async function assertReadOnly() {
await c('Page.navigate', { url: `${base}/#sources` });
await c('Page.reload', { ignoreCache: true }); await wait(2500);
await setInput('#source-select', source); await wait(1500);
const readOnlyState = await ev(`(()=>({note: document.querySelector('[aria-label="Classification override"] .state-note.error')?.innerText ?? null, form: !!document.querySelector('.override-form'), submit: !!document.querySelector('[data-testid=override-submit]')}))()`);
assert.equal(readOnlyState.form, false, 'the override form is still offered when the store is not writable');
assert.equal(readOnlyState.submit, false, 'a submit control exists although the store is not writable');
assert.match(readOnlyState.note ?? '', /read-only/, `no read-only explanation was shown: ${readOnlyState.note}`);
assert.match(readOnlyState.note ?? '', /store not configured|override store/, `the read-only note does not name the cause: ${readOnlyState.note}`);
const readonlyShot = await c('Page.captureScreenshot', { format: 'png' });
await writeFile(`${out}/override-readonly.png`, Buffer.from(readonlyShot.data, 'base64'));
return readOnlyState;
}


// A store whose history does not verify must refuse writes and disable the form. This runs against a
// genuinely tampered sqlite file, because a synthesised response is exactly what hid the defect.
async function assertBrokenChain() {
  const state = await historyOf();
  assert.equal(state.chain_valid, false, 'the tampered store still reports a valid chain');
  const before = state.history.length;
  const refused = await fetch(`${api}/classification/override`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, actor: 'ops-supervisor', reason: 'appending onto a broken chain', to_label: 'BATCH' })
  });
  const body = await refused.json();
  assert.equal(refused.status, 503, `a broken chain must refuse the write: got ${refused.status}`);
  assert.match(body.detail ?? '', /integrity/, `the refusal does not name the integrity failure: ${body.detail}`);
  const after = await historyOf();
  assert.equal(after.history.length, before, 'a refused write was appended to the broken chain');
  await c('Page.navigate', { url: `${base}/#sources` });
  await c('Page.reload', { ignoreCache: true }); await wait(2500);
  await setInput('#source-select', source); await wait(1500);
  const dom = await ev(`(()=>{const panel=document.querySelector('[aria-label="Classification override"]'); const submit=document.querySelector('[data-testid=override-submit]'); const author=document.querySelector('#override-author'); return {help: panel?.querySelector('#override-form-help')?.innerText ?? null, form: !!document.querySelector('.override-form'), submit: submit ? submit.disabled : null, author: author ? author.disabled : null, chainTag: panel?.innerText.includes('integrity check') ?? false}})()`);
  assert.equal(dom.form, true, 'the form disappeared instead of disabling itself');
  assert.equal(dom.submit, true, 'the submit control is not disabled over a broken chain');
  assert.equal(dom.author, true, 'the author field is not disabled over a broken chain');
  assert.match(dom.help ?? '', /integrity/i, `the panel does not explain the broken chain: ${dom.help}`);
  assert.equal(dom.chainTag, true, 'the panel does not show the chain verdict as failed');
  const shot = await c('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${out}/override-broken-chain.png`, Buffer.from(shot.data, 'base64'));
  return { chainValid: state.chain_valid, post: { status: refused.status, detail: body.detail }, historyUnchanged: after.history.length === before, dom };
}

if (process.env.OVERRIDE_STORE === 'broken') {
  const state = await assertBrokenChain();
  console.log(JSON.stringify({ base, mode: 'broken-chain', store: 'tampered on disk', brokenChain: state }, null, 1));
  ws.close();
  process.exit(0);
}

if (process.env.OVERRIDE_STORE === 'absent') {
  const state = await assertReadOnly();
  console.log(JSON.stringify({ base, mode: 'read-only', store: 'unconfigured', readOnlyFallback: state }, null, 1));
  ws.close();
  process.exit(0);
}

// Painted-surface contrast probe: axe reports color-contrast as incomplete on this layout.
const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  // SVG text paints on the shape behind it, not on the page background: resolve the
  // nearest enclosing <g>'s rect fill first, then fall back to the HTML ancestors.
  // Only a <g class="node"> paints a filled box under its own text; chart labels sit on the
  // panel behind the chart, and <title>/<desc> are never painted at all.
  const svgSurface = el => {
    if (!el.ownerSVGElement) return null;
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node.tagName.toLowerCase() === 'g' && node.classList.contains('node')) {
        for (const child of node.children) {
          if (child.tagName.toLowerCase() === 'rect') {
            const fill = parse(getComputedStyle(child).fill);
            if (fill.length >= 3) return fill.slice(0, 3);
          }
        }
      }
      if (node.tagName.toLowerCase() === 'svg') {
        for (let host = node.parentElement; host; host = host.parentElement) {
          const bg = parse(getComputedStyle(host).backgroundColor);
          if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3);
        }
        return null;
      }
    }
    return null;
  };
  const background = el => {
    const painted = svgSurface(el);
    if (painted) return painted;
    for (let node = el; node; node = node.parentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      const parts = parse(bg);
      if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; const pairs = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    // SVG text paints with fill, never with color: reading .color there reports the
    // inherited HTML colour and silently measures the wrong pair.
    let fg = parse(style.color).slice(0, 3);
    let fgSource = 'color';
    if (el.ownerSVGElement) {
      const fill = style.fill;
      if (fill && fill !== 'none') { fg = parse(fill).slice(0, 3); fgSource = 'fill'; }
    }
    const bg = background(el);
    if (fgSource === 'fill') {
      const alpha = (parse(style.fill)[3] ?? 1) * (Number(style.fillOpacity ?? 1));
      if (alpha < 1) fg = fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));
    }
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    const record = { text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)), size, weight, fgSource, fg: fg.map(Math.round), bg: bg.map(Math.round) };
    if (fgSource === 'fill') pairs.push({ text: text.slice(0, 24), fg: style.fill, bg: 'rgb(' + bg.map(Math.round).join(' ') + ')', ratio: Number(ratio.toFixed(2)) });
    if (ratio < (large ? 3 : 4.5)) failures.push(record);
  }
  const min = pairs.length ? Math.min(...pairs.map(p => p.ratio)) : null;
  return { failures, measured, paintMin: min, pairs };
})()`;



/** Pause the next matching request so the DOM can be inspected mid-flight. */
async function withPausedPost(handler) {
  await c('Fetch.enable', { patterns: [{ urlPattern: '*/api/classification/override*', requestStage: 'Request' }] });
  const seen = [];
  let seenAt = 0;
  const done = (async () => {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const index = events.findIndex(m => m.method === 'Fetch.requestPaused');
      if (index >= 0) {
        const paused = events.splice(index, 1)[0].params;
        const record = await handler(paused);
        if (record) { seen.push(record); seenAt = Date.now(); }
        continue;
      }
      // Keep answering the panel's own reload requests for a moment after the POST lands,
      // so the follow-up GET is never left paused with the panel stuck on "Loading".
      if (seen.length && Date.now() - seenAt > 1500) break;
      await wait(50);
    }
  })();
  return { seen, done, stop: async () => { await c('Fetch.disable'); } };
}

await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: `${base}/#sources` });
await wait(2500);
await ev(`(localStorage.setItem('livelens.theme','light'), document.documentElement.dataset.theme='light', localStorage.setItem('livelens.operator','ops-supervisor'), true)`);
await c('Page.reload'); await wait(2500);
await setInput('#source-select', source);
await wait(1500);

const before = await historyOf();
assert.equal(Array.isArray(before.history), true, 'override history is not readable from the API');
const reportedBefore = await fetch(`${api}/classification?source=${encodeURIComponent(source)}`).then(r => r.json());
assert.equal(reportedBefore.override_applied, false, 'the run needs a fresh store: an override is already in force');

// The panel must exist and be writable while the API advertises an append-only store.
const panel = await ev(`(()=>{const form=document.querySelector('.override-form'); const btn=document.querySelector('[data-testid=override-submit]'); const table=document.querySelector('[data-testid=override-history]'); return {form:!!form, submit:!!btn, disabled: btn ? btn.disabled : null, table:!!table, computed: document.querySelector('#override-computed')?.textContent ?? null, chain: document.body.innerText.includes('Every entry re-hashes to its predecessor') };})()`);
assert.equal(panel.form, true, 'the override form is missing on the Source Inspector');
assert.equal(panel.table, true, 'the append-only history table is missing');
assert.equal(panel.disabled, false, 'the control is disabled although the API advertises a writable store');
assert.equal(panel.computed !== null && panel.computed.length > 0, true, 'the computed label is not shown');
assert.equal(panel.chain, true, 'the chain verdict is not shown');

// Optimistic row, then the API's answer.
await setInput('#override-author', 'ops-supervisor');
await setInput('#override-label', 'BATCH');
await setInput('#override-reason', 'known upstream fault in the USGS poller');
const optimistic = await ev(`(()=>{const late=document.querySelector('#override-computed'); return late ? late.textContent : null})()`);
const paused = await withPausedPost(async pausedRequest => {
  if (pausedRequest.request.method !== 'POST') { await c('Fetch.continueRequest', { requestId: pausedRequest.requestId }); return null; }
  const seenPending = await ev(`(()=>{const row=document.querySelector('[data-testid=override-pending]'); return row ? {busy: row.getAttribute('aria-busy'), text: row.innerText} : null})()`);
  const postData = pausedRequest.request.postData ?? '';
  await c('Fetch.continueRequest', { requestId: pausedRequest.requestId });
  return { postData, seenPending };
});
await click('[data-testid=override-submit]');
await paused.done;
await paused.stop();
await wait(1800);

assert.equal(paused.seen.length, 1, `expected one POST, saw ${paused.seen.length}`);
const body = JSON.parse(paused.seen[0].postData);
assert.deepEqual(Object.keys(body).sort(), ['actor', 'from_label', 'reason', 'source', 'to_label'], `POST body fields: ${Object.keys(body)}`);
assert.equal(body.source, source, 'POST body carries the wrong source');
assert.equal(body.actor, 'ops-supervisor', 'POST body carries the wrong actor');
assert.equal(body.reason, 'known upstream fault in the USGS poller', 'POST body carries the wrong reason');
assert.equal(body.to_label, 'BATCH', 'POST body carries the wrong target label');
assert.equal(body.from_label, reportedBefore.computed_label, `POST body from_label ${body.from_label} must equal the computed label ${reportedBefore.computed_label}`);
assert.equal(/recorded_at|timestamp/.test(paused.seen[0].postData), false, 'the client must not choose the recorded time');

assert.notEqual(paused.seen[0].seenPending, null, 'no optimistic pending row was shown while the POST was in flight — the flow is not optimistic');
assert.equal(paused.seen[0].seenPending.busy, 'true', 'the optimistic row is not marked busy');
assert.match(paused.seen[0].seenPending.text, /known upstream fault/, 'the optimistic row does not carry the reason');

const after = await historyOf();
assert.equal(after.history.length, before.history.length + 1, 'the API did not record exactly one new entry');
const newest = after.history[after.history.length - 1];
assert.equal(newest.actor, 'ops-supervisor');
assert.equal(newest.reason, 'known upstream fault in the USGS poller');
assert.equal(newest.to_label, 'BATCH');

const rendered = await ev(`(()=>{const row=document.querySelector('[data-testid=override-row]'); return row ? row.innerText : null})()`);
assert.notEqual(rendered, null, 'the confirmed audit row is not rendered');
for (const part of ['ops-supervisor', 'known upstream fault', 'BATCH', newest.entry_sha256.slice(0, 12)]) {
  assert.equal(rendered.includes(part), true, `the rendered audit row is missing ${part}: ${rendered}`);
}
assert.equal(rendered.includes(newest.recorded_at), true, 'the rendered audit row does not show the server timestamp');
const pendingGone = await ev(`document.querySelector('[data-testid=override-pending]') === null`);
assert.equal(pendingGone, true, 'the optimistic row survived after the API answered');
const confirmed = await ev(`document.querySelector('[data-testid=override-confirmed]')?.innerText ?? null`);
assert.notEqual(confirmed, null, 'no confirmation message was shown');
const reportedLabel = await fetch(`${api}/classification?source=${encodeURIComponent(source)}`).then(r => r.json());
assert.equal(reportedLabel.override_applied, true, 'the API is not reporting the override as applied');
assert.equal(reportedLabel.label, 'BATCH');
assert.notEqual(reportedLabel.computed_label, 'BATCH', 'the computed label was overwritten instead of kept');

// A client-claimed from_label must be refused by the API, never appended to the chain.
const mismatch = await fetch(`${api}/classification/override`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ source, actor: 'ops-supervisor', reason: 'claims a label the detector never reported', from_label: 'BATCH', to_label: 'STREAMING' })
});
const mismatchBody = await mismatch.json();
assert.equal(mismatch.status, 409, `a mismatched from_label must be refused: got ${mismatch.status}`);
assert.match(mismatchBody.detail ?? '', /from_label/, 'the refusal does not name the field');
assert.match(mismatchBody.detail ?? '', new RegExp(reportedBefore.computed_label), 'the refusal does not name the authoritative computed label');
const afterMismatch = await historyOf();
assert.equal(afterMismatch.history.length, after.history.length, 'a refused mismatch changed the stored history');

// axe in both appearances at desktop and mobile, with the override panel and history on screen.
const axe = [];
for (const [theme, width, height] of [['light', 1440, 900], ['dark', 1440, 900], ['light', 390, 844], ['dark', 390, 844]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await ev(`(localStorage.setItem('livelens.theme',${JSON.stringify(theme)}), document.documentElement.dataset.theme=${JSON.stringify(theme)}, true)`);
  await c('Page.navigate', { url: `${base}/#sources` }); await wait(2000);
  const present = await ev(`(()=>{const t=document.querySelector('[data-testid=override-history]'); return {rows: document.querySelectorAll('[data-testid=override-row]').length, form: !!document.querySelector('.override-form'), overflow: document.documentElement.scrollWidth > innerWidth + 1};})()`);
  assert.equal(present.form, true, `${theme} ${width}: override form missing`);
  assert.equal(present.rows >= 1, true, `${theme} ${width}: history rows missing`);
  assert.equal(present.overflow, false, `${theme} ${width}: horizontal overflow`);
  await ev(axeSource);
  const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
  const shot = await c('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${out}/override-${theme}-${width}x${height}.png`, Buffer.from(shot.data, 'base64'));
  const contrast = await ev(CONTRAST_PROBE);
  axe.push({ theme, viewport: `${width}x${height}`, ...present, ...audit, contrastMeasured: contrast.measured, contrastPaintMin: contrast.paintMin, contrastFailures: contrast.failures });
}
const violations = axe.reduce((n, a) => n + a.violations.length, 0);
assert.equal(violations, 0, `axe violations: ${JSON.stringify(axe.filter(a => a.violations.length))}`);
const contrastFailures = axe.reduce((n, a) => n + a.contrastFailures.length, 0);
assert.equal(contrastFailures, 0, `painted contrast failures: ${JSON.stringify(axe.flatMap(a => a.contrastFailures))}`);
assert.equal(axe.every(a => a.contrastMeasured > 0), true, 'the contrast probe measured no text');

console.log(JSON.stringify({
  base, source, computedLabelShown: optimistic,
  post: { fields: Object.keys(body).sort(), body, optimisticRow: paused.seen[0].seenPending },
  serverEntry: { id: newest.id, actor: newest.actor, to_label: newest.to_label, recorded_at: newest.recorded_at, entry_sha256: newest.entry_sha256.slice(0, 12) },
  renderedRow: rendered,
  reportedAfterOverride: { label: reportedLabel.label, computed_label: reportedLabel.computed_label, override_applied: reportedLabel.override_applied },
  fromLabelMismatch: { status: mismatch.status, detail: mismatchBody.detail, historyUnchanged: afterMismatch.history.length === after.history.length },
  axe
}, null, 1));
ws.close();
