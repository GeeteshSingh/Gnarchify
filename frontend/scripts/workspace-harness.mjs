/**
 * Browser harness for the Phase 4 workspace: the home variant is chosen from real
 * control-plane state, each read-only evidence screen's numbers equal its endpoint, and
 * every "not measured" case appears when the value is absent. axe 0 and painted contrast 0
 * in both themes at 1440 and 390.
 *
 * Run against a live API + Vite proxy and headless Chrome (--remote-debugging-port=9227).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile, writeFile, rm, mkdir } from 'node:fs/promises';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5237'}`;
const apiBase = `http://127.0.0.1:${process.env.LIVELENS_API_PORT || '8137'}`;
const python = process.env.LIVELENS_PYTHON || 'python3';
const seedScript = new URL('./workspace_seed.py', import.meta.url).pathname;
const projectionDb = process.env.LIVELENS_DB;
const sourcesDb = process.env.LIVELENS_SOURCES_DB;
const evidencePath = process.env.LIVELENS_V3_EVIDENCE;
const out = process.env.SCREENSHOT_DIR || '/tmp/gnar37';
await mkdir(out, { recursive: true });

const api = async path => { const res = await fetch(`${apiBase}${path}`); return { status: res.status, body: await res.json().catch(() => null) }; };
const seed = mode => {
  const run = spawnSync(python, [seedScript, '--projection', projectionDb, '--sources', sourcesDb, '--mode', mode], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`seed ${mode} failed: ${run.stderr || run.stdout}`);
  return JSON.parse(run.stdout.trim());
};

const tabs = await (await fetch(`http://localhost:${process.env.CDP_PORT || '9227'}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const text = () => ev('document.body.innerText');
const until = async (expression, label, timeout = 9000) => { const start = Date.now(); while (Date.now() - start < timeout) { if (await ev(`Boolean(${expression})`)) return; await wait(150); } throw new Error(`timed out: ${label} :: ${(await text()).slice(0, 400)}`); };
const shot = async name => { const png = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(png.data, 'base64')); };
const results = {};
const step = (name, detail) => { results[name] = detail; console.log(`ok ${name}: ${JSON.stringify(detail)}`); };

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

async function goto(hash, theme = 'light', width = 1440, height = 900) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${ui}/?t=${Date.now()}${hash}` });
  await wait(400);
  await ev(`(()=>{try{localStorage.setItem('livelens.theme', ${JSON.stringify(theme)});}catch(e){} document.documentElement.dataset.theme = ${JSON.stringify(theme)}; return true;})()`);
  await wait(1400);
  if ((await text()).includes('DATA MODE · unavailable')) {
    await c('Page.navigate', { url: `${ui}/?t=${Date.now()}b${hash}` });
    await wait(400);
    await ev(`(()=>{try{localStorage.setItem('livelens.theme', ${JSON.stringify(theme)});}catch(e){} document.documentElement.dataset.theme = ${JSON.stringify(theme)}; return true;})()`);
    await wait(1400);
  }
}

async function a11y(label) {
  const contrast = await ev(CONTRAST_PROBE);
  await ev(axeSource);
  const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id),incomplete:r.incomplete.map(v=>v.id)}))`, true);
  assert.deepEqual(contrast.failures, [], `${label}: painted contrast failures ${JSON.stringify(contrast.failures.slice(0, 4))}`);
  assert.deepEqual(audit.violations, [], `${label}: axe violations ${JSON.stringify(audit.violations)}`);
  return { contrastMeasured: contrast.measured, paintMin: contrast.paintMin, axe: 0 };
}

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
  return { failures: failures.slice(0,10), measured, paintMin: min };
})()`;

async function auditRoute(hash, label, expectExpr, capture = true) {
  const record = {};
  for (const theme of ['light', 'dark']) {
    for (const [vp, width, height] of [['1440', 1440, 900], ['390', 390, 844]]) {
      await goto(hash, theme, width, height);
      if (expectExpr) await until(expectExpr, `${label} ${theme} ${vp}`);
      record[`${theme}_${vp}`] = await a11y(`${label} ${theme} ${vp}`);
      if (capture && (vp === '1440' || (theme === 'light' && vp === '390'))) await shot(`${label}-${theme}-${vp}`);
    }
  }
  return record;
}

/* ---------- 1. idle ---------- */
seed('idle');
await goto('#home');
await until(`document.querySelector('.home')?.dataset.variant === 'idle'`, 'idle variant');
const idle = await text();
assert.match(idle, /No source is configured/);
assert.match(idle, /Add a source/);
assert.match(idle, /Nothing/);
assert.ok(!/Sources running/.test(idle), 'idle home did not claim running sources');
step('home-idle', { variant: await ev(`document.querySelector('.home').dataset.variant`) });
results['a11y-home-idle'] = await auditRoute('#home', 'home-idle', `document.querySelector('.home')?.dataset.variant === 'idle'`);

/* ---------- 2. active ---------- */
seed('active');
const sourcesApi = (await api('/sources')).body.sources;
const ingest = (await api('/ingest/state')).body;
const dlq = (await api('/v3/dead-letters')).body;
const dq = (await api('/v3/data-quality')).body;
assert.equal(sourcesApi.length, 1);
assert.equal(dlq.total, 2);
assert.equal(dq.total_events, 3);

await goto('#home');
await until(`document.querySelector('.home')?.dataset.variant === 'active'`, 'active variant');
const active = await text();
assert.match(active, /1 of 1/);
assert.ok(active.includes(String(sourcesApi[0].records_ingested)), 'home did not show the source record count');
assert.ok(active.includes('Not measured') || active.includes('messages awaiting projection'), 'pipeline summary missing');
step('home-active', { variant: await ev(`document.querySelector('.home').dataset.variant`), records: sourcesApi[0].records_ingested });
results['a11y-home-active'] = await auditRoute('#home', 'home-active', `document.querySelector('.home')?.dataset.variant === 'active'`);

/* ---------- source detail, reached from a source row ---------- */
await goto('#sources');
await until(`document.querySelector('[data-source-id="${sourcesApi[0].id}"]')`, 'source row');
await ev(`document.querySelector('[data-source-id="${sourcesApi[0].id}"] [data-action="inspect"]').click()`);
await wait(1500);
await until(`document.querySelector('[data-testid="detail-records"]')`, 'source detail');
const detailRecords = await ev(`document.querySelector('[data-testid="detail-records"]').innerText`);
const detailEvent = await ev(`document.querySelector('[data-testid="detail-last-event"]').innerText`);
assert.equal(detailRecords, sourcesApi[0].records_ingested.toLocaleString(), 'source detail record count != /sources');
assert.equal(detailEvent, sourcesApi[0].last_event_at, 'source detail last event != /sources');
step('source-detail', { records: detailRecords, lastEvent: detailEvent, lifecycle: await ev(`document.querySelector('[data-testid="detail-lifecycle"]').innerText`) });
results['a11y-source-detail'] = await auditRoute(`#source?id=${encodeURIComponent(sourcesApi[0].id)}`, 'source-detail', `document.querySelector('[data-testid="detail-records"]')`);

/* ---------- quarantine ---------- */
await goto('#quarantine');
await until(`document.querySelector('[data-testid="dlq-total"]')`, 'quarantine total');
assert.equal(await ev(`document.querySelector('[data-testid="dlq-total"]').innerText`), dlq.total.toLocaleString(), 'quarantine total != /v3/dead-letters');
assert.match(await text(), /schema_mismatch/);
assert.match(await text(), /GET \/api\/v3\/dead-letters/);
step('quarantine', { total: dlq.total, reasons: dlq.entries.map(e => e.reason) });
results['a11y-quarantine'] = await auditRoute('#quarantine', 'quarantine', `document.querySelector('[data-testid="dlq-total"]')`);

/* ---------- data quality ---------- */
await goto('#quality');
await until(`document.querySelector('[data-testid="quality-events"]')`, 'quality counts');
assert.equal(await ev(`document.querySelector('[data-testid="quality-events"]').innerText`), dq.total_events.toLocaleString(), 'quality events != /v3/data-quality');
assert.equal(await ev(`document.querySelector('[data-testid="quality-quarantined"]').innerText`), dq.quarantined_total.toLocaleString(), 'quality quarantined != /v3/data-quality');
assert.match(await text(), /GET \/api\/v3\/data-quality/);
assert.match(await text(), /Fail/, 'a non-zero quarantine count must read as a failed expectation');
step('quality', { events: dq.total_events, quarantined: dq.quarantined_total });
results['a11y-quality'] = await auditRoute('#quality', 'quality', `document.querySelector('[data-testid="quality-events"]')`);

/* ---------- consumer and recovery: not measured, then measured ---------- */
if (evidencePath) await rm(evidencePath, { force: true });
await goto('#consumers');
await until(`document.querySelector('[data-testid="lag-not-measured"]') || document.querySelector('[data-testid="lag-group"]')`, 'consumer lag');
assert.ok((await text()).includes('Not measured'), 'consumer screen did not report absent evidence as not measured');
step('consumer-not-measured', { lag: (await api('/v3/consumer-lag')).body.available, recovery: (await api('/v3/recovery')).body.available });
results['a11y-consumers'] = await auditRoute('#consumers', 'consumers', `document.querySelector('[data-testid="lag-not-measured"]') || document.querySelector('[data-testid="lag-group"]')`);

if (evidencePath) {
  const evidence = {
    lag: { basis: 'recorded_lag_evidence', group: 'livelens-silver', observed_at: '2026-12-14T08:04:00.000Z',
      partitions: [{ topic: 'livelens.bronze.raw.v1', partition: 0, lag: 4, committed_offset: 96 }] },
    recovery: [{ at: '2026-12-14T07:50:00.000Z', component: 'consumer', detail: 'rebalanced' }],
    quality_series: [],
  };
  await writeFile(evidencePath, JSON.stringify(evidence));
  const lagApi = (await api('/v3/consumer-lag')).body;
  assert.equal(lagApi.available, true);
  await goto('#consumers');
  await until(`document.querySelector('[data-testid="lag-group"]')`, 'measured lag');
  assert.equal(await ev(`document.querySelector('[data-testid="lag-group"]').innerText`), 'livelens-silver');
  assert.equal(await ev(`document.querySelector('[data-testid="lag-partitions"]').innerText`), String(lagApi.partitions.length));
  assert.ok((await text()).includes('4'), 'lag value missing from the partition table');
  step('consumer-measured', { group: lagApi.group, partitions: lagApi.partitions.length });
  results['a11y-consumers-measured'] = await auditRoute('#consumers', 'consumers-measured', `document.querySelector('[data-testid="lag-group"]')`, false);
}

/* ---------- 3. failure ---------- */
seed('failure');
await goto('#home');
await until(`document.querySelector('.home')?.dataset.variant === 'failure'`, 'failure variant');
const failure = await text();
assert.match(failure, /upstream returned HTTP 503/);
assert.equal(await ev(`document.querySelector('.home-source')?.dataset.state`), 'failed', 'the failed source is not listed first');
step('home-failure', { variant: 'failure', first: await ev(`document.querySelector('.home-source .src-name').innerText`) });
results['a11y-home-failure'] = await auditRoute('#home', 'home-failure', `document.querySelector('.home')?.dataset.variant === 'failure'`);

await writeFile(`${out}/workspace-harness-transcript.json`, JSON.stringify({ ui, apiBase, results }, null, 2));
console.log(JSON.stringify({ result: 'pass', cases: Object.keys(results) }, null, 1));
ws.close();
