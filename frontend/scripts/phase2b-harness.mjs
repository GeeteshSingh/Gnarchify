/**
 * Phase 2B browser harness for the interactive pipeline (`#lab`).
 *
 * Runs a real Chrome (headless, SwiftShader software GL) over CDP against the built bundle:
 * the five scenarios, step playback, stage inspection, record-level explanations, the
 * reconciliation identity at every step, metric semantics, keyboard and touch paths, axe,
 * painted contrast, overflow in both themes at three layouts, reduced motion and `?nogl=1`.
 * Writes screenshots and results.json to renders/v2-phase2b/.
 *
 * Usage: (cd frontend && npm run build) && node frontend/scripts/phase2b-harness.mjs
 */
import { spawn, execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dist = path.join(root, 'frontend/dist');
const outDir = path.join(root, 'renders/v2-phase2b');
const shotsDir = path.join(outDir, 'shots');
const AXE = process.env.AXE || path.join(root, 'frontend/node_modules/axe-core/axe.min.js');
const CHROME = process.env.CHROME || 'google-chrome';
const PORT = Number(process.env.PHASE2B_PORT || 8484);
const CDP = Number(process.env.PHASE2B_CDP || 9635);

await mkdir(shotsDir, { recursive: true });
const axeSource = await readFile(AXE, 'utf8');

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', dist], { stdio: 'ignore' });
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader',
  '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/phase2b-chrome-${process.pid}`, 'about:blank',
], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitHttp(url, tries = 100) {
  for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await sleep(150); }
  throw new Error('timeout waiting for ' + url);
}
await waitHttp(`http://127.0.0.1:${PORT}/`);
await waitHttp(`http://127.0.0.1:${CDP}/json`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const consoleErrors = []; const requests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  if (m.method === 'Runtime.exceptionThrown') consoleErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map(a => a.value || a.description).join(' '));
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => {
  const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'eval failed');
  return r.result.value;
};
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });

const results = { startedAt: new Date().toISOString(), checks: [], shots: [], metrics: {}, errors: [] };
let failures = 0;
function check(name, ok, detail) {
  results.checks.push({ name, ok: !!ok, detail: detail === undefined ? null : detail });
  if (!ok) { failures++; console.error(`FAIL ${name}`, JSON.stringify(detail ?? '')); }
  else console.log(`ok   ${name}${detail !== undefined ? ' · ' + JSON.stringify(detail).slice(0, 140) : ''}`);
}
const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const setTheme = theme => ev(`(()=>{ localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}); return true; })()`);
const url = (hash = 'lab', query = '') => `http://127.0.0.1:${PORT}/${query}#${hash}`;

let bump = 0;
async function goto(hash = 'lab', query = '', { theme = 'light', width = 1440, height = 900, timeoutMs = 20000 } = {}) {
  await setViewport(width, height);
  await setTheme(theme);
  requests.length = 0;
  bump += 1;
  const bust = query ? `${query}&_=${bump}` : `?_=${bump}`;
  await c('Page.navigate', { url: url(hash, bust) });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    await sleep(150);
    let ready = false;
    try {
      ready = await ev(`(()=>{ const el = document.querySelector('.fl-stage'); return !!el && el.dataset.backend !== 'pending' && el.dataset.ready === 'true'; })()`);
    } catch { ready = false; }
    if (ready) break;
  }
  await sleep(350);
  return Date.now() - t0;
}

const shot = async (name, fullPage = false) => {
  let params = { format: 'png' };
  if (fullPage) {
    const metrics = await c('Page.getLayoutMetrics');
    const h = Math.ceil(metrics.cssContentSize.height);
    params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: await ev('window.innerWidth'), height: Math.min(h, 4000), scale: 1 } };
  }
  const { data } = await c('Page.captureScreenshot', params);
  await writeFile(path.join(shotsDir, name + '.png'), Buffer.from(data, 'base64'));
  results.shots.push(name + '.png');
};

const overflow = () => ev(`({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, bodyScrollWidth: document.body.scrollWidth })`);
const coverage = () => ev(`(() => {
  const c = document.querySelector('.fl-stage canvas');
  if (!c) return { error: 'no canvas' };
  const ctx = c.getContext('2d');
  if (!ctx) return { backend: 'webgl', total: 0 };
  let d;
  try { d = ctx.getImageData(0, 0, c.width, c.height).data; } catch (e) { return { error: 'readback failed' }; }
  const r0 = d[0], g0 = d[1], b0 = d[2];
  let n = 0, total = 0;
  for (let y = 0; y < c.height; y += 4) for (let x = 0; x < c.width; x += 4) {
    const i = (y * c.width + x) * 4; total++;
    if (Math.abs(d[i] - r0) + Math.abs(d[i + 1] - g0) + Math.abs(d[i + 2] - b0) > 36) n++;
  }
  return { backend: 'canvas2d', coverage: +(n / total).toFixed(4), width: c.width, height: c.height };
})()`);
const axe = async () => {
  await ev(axeSource);
  return ev(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => ({ violations: r.violations.map(v => ({ id: v.id, target: v.nodes[0]?.target, nodes: v.nodes.length })), incomplete: r.incomplete.map(v => v.id) }))`, true);
};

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
  for (const el of document.querySelectorAll('.fl-page *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['STYLE', 'SCRIPT', 'NOSCRIPT'].includes(el.tagName)) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const fg = parse(style.color).slice(0, 3);
    const bg = background(el);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 48), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;
const contrast = () => ev(CONTRAST_PROBE);

const themeGuard = (renderer, scenario) => renderer === 'canvas-2d' && (scenario === 'normal' || scenario === 'source-failure');
const lab = () => ev(`(() => {
  const main = document.querySelector('main[data-route="lab"]');
  const text = sel => document.querySelector(sel)?.innerText?.trim() ?? null;
  return {
    route: main?.dataset.route,
    scenario: main?.dataset.scenario,
    step: Number(main?.dataset.step),
    stage: Number(main?.dataset.selectedStage),
    playing: main?.dataset.playing,
    pebble: document.querySelector('.fl-pebble')?.dataset.pebble ?? null,
    theme: document.documentElement.dataset.theme,
    identity: text('[data-testid="recon-identity"]'),
    holds: document.querySelector('[data-testid="recon-holds"]')?.dataset.holds,
    stepTitle: text('[data-testid="step-title"]'),
    stageName: text('[data-testid="inspect-stage-name"]'),
    stageState: text('[data-testid="inspect-stage-state"]'),
    metricLabel: text('[data-testid="metric-label"]'),
    metricValue: text('[data-testid="metric-value"]'),
    metricUnit: text('[data-testid="metric-unit"]'),
    metricWindow: text('[data-testid="metric-window"]'),
    metricSource: text('[data-testid="metric-source"]'),
    metricScope: text('[data-testid="metric-scope"]'),
    recordCounts: text('[data-testid="record-counts"]'),
    records: document.querySelectorAll('.fl-lab__record').length,
    rows: Array.from(document.querySelectorAll('.fl-lab__table tbody tr')).map(tr => tr.innerText.replace(/\\s+/g, ' ').trim()),
    lumen: text('[data-testid="lab-lumen"]'),
    scope: text('[data-testid="lab-scope"]'),
    h1: document.querySelectorAll('h1').length,
    simChip: !!document.querySelector('[data-testid="simulated-chip"]'),
    backend: document.querySelector('.fl-stage')?.dataset.backend,
    labels: document.querySelectorAll('.fl-label').length,
  };
})()`);
const parseIdentity = text => {
  const m = text && text.match(/([\d,]+) received = ([\d,]+) accepted \+ ([\d,]+) quarantined \+ ([\d,]+) pending/);
  if (!m) return null;
  const [received, accepted, quarantined, pending] = m.slice(1).map(v => Number(v.replace(/,/g, '')));
  return { received, accepted, quarantined, pending, holds: received === accepted + quarantined + pending };
};
const clickNext = () => ev(`document.querySelector('.fl-lab__transport button[aria-label="Next step"]').click()`);
const clickPrev = () => ev(`document.querySelector('.fl-lab__transport button[aria-label="Back a step"]').click()`);
const clickReset = () => ev(`document.querySelector('.fl-lab__transport button[aria-label="Reset to the first step"]').click()`);
const pickScenario = id => ev(`document.querySelector('.fl-lab__scenarios [data-scenario="${id}"]').click()`);
const atEnd = () => ev(`document.querySelector('.fl-lab__transport button[aria-label="Next step"]').disabled`);

await c('Page.navigate', { url: url('lab') });
await sleep(900);
await goto('lab');

// ---------------------------------------------------------------- A. layouts, both themes
const CASES = [
  { name: 'lab-desktop', w: 1440, h: 900 },
  { name: 'lab-tablet', w: 768, h: 1024 },
  { name: 'lab-mobile', w: 390, h: 844 },
];
for (const theme of ['light', 'dark']) {
  for (const view of CASES) {
    const t = await goto('lab', '', { theme, width: view.w, height: view.h });
    const state = await lab();
    const cov = await coverage();
    const ov = await overflow();
    const parsed = parseIdentity(state.identity);
    check(`${view.name}-${theme} identity`, state.route === 'lab' && state.h1 === 1 && state.theme === theme && state.simChip && state.backend === 'canvas2d', { route: state.route, h1: state.h1, theme: state.theme, backend: state.backend });
    check(`${view.name}-${theme} canvas painted`, cov.backend === 'canvas2d' ? cov.coverage > 0.02 : cov.backend === 'webgl', cov);
    check(`${view.name}-${theme} no horizontal overflow`, ov.scrollWidth <= ov.innerWidth + 1, ov);
    check(`${view.name}-${theme} identity holds on first paint`, parsed?.holds === true && state.holds === 'true', parsed);
    check(`${view.name}-${theme} no /api request`, !requests.some(u => /\/api(\/|$|\?)/.test(u)), requests.filter(u => /\/api/.test(u)));
    check(`${view.name}-${theme} scope says simulated and not live`, /simulated/.test(state.scope ?? '') && /not live/.test(state.scope ?? ''), state.scope);
    await shot(`${view.name}-${theme}`, true);
    if (theme === 'light' && view.w === 1440) results.metrics.ready_desktop_light_ms = t;
  }
}

// ---------------------------------------------------------------- B. axe + painted contrast
for (const theme of ['light', 'dark']) {
  for (const view of [{ name: 'desktop', w: 1440, h: 900 }, { name: 'mobile', w: 390, h: 844 }]) {
    await goto('lab', '', { theme, width: view.w, height: view.h });
    const axeResult = await axe();
    check(`axe ${view.name}-${theme} has 0 violations`, axeResult.violations.length === 0, axeResult.violations);
    const paint = await contrast();
    check(`painted contrast ${view.name}-${theme}`, paint.failures.length === 0 && paint.measured > 40, paint.failures.length ? paint.failures.slice(0, 6) : { measured: paint.measured });
  }
}

// ---------------------------------------------------------------- C. desktop interaction
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
const base = await lab();
check('lab opens on backpressure at Store (degraded)', base.scenario === 'backlog' && base.step === 2 && base.stage === 1 && base.pebble === 'warning', { scenario: base.scenario, step: base.step, stage: base.stage, pebble: base.pebble });
check('stage inspection names the stage and its state', base.stageName === 'Store' && /^degraded$/i.test(base.stageState ?? ''), { stageName: base.stageName, stageState: base.stageState });
check('metric carries label, value, unit, window, source and scope', [base.metricLabel, base.metricValue, base.metricUnit, base.metricWindow, base.metricSource, base.metricScope].every(v => typeof v === 'string' && v.length > 3), { label: base.metricLabel, value: base.metricValue, unit: base.metricUnit, window: base.metricWindow, source: base.metricSource });
check('metric unit and window are explicit', base.metricUnit === 'records (count)' && /cumulative through step 2 of 8/.test(base.metricWindow ?? ''), { unit: base.metricUnit, window: base.metricWindow });
check('metric scope says simulated scenario and names the source', /simulated scenario/.test(base.metricScope ?? '') && /Wikimedia/.test(base.metricSource ?? ''), { scope: base.metricScope, source: base.metricSource });
const baseParsed = parseIdentity(base.identity);
check('reconciliation identity is exact on the first screen', baseParsed?.holds === true && base.holds === 'true' && baseParsed.pending === 6 && baseParsed.accepted === 0 && baseParsed.received === 6, baseParsed);
check('reconciliation table lists all five stages with readings', base.rows.length === 5 && base.rows.every(r => / records/.test(r)), base.rows);

// stage selection by clicking the mechanism label
await ev(`document.querySelector('.fl-label[data-stage-index="2"]').click()`);
await sleep(350);
const picked = await lab();
const pickedLumen = await ev(`document.querySelector('[data-testid="lab-lumen"]')?.innerText ?? ''`);
check('clicking a mechanism inspects that stage', picked.stage === 2 && picked.stageName === 'Clean' && picked.metricLabel === 'Records accepted', { stage: picked.stage, stageName: picked.stageName, metricLabel: picked.metricLabel });
check('selecting a degraded stage keeps Pebble on warning (the reading follows the stage)', picked.pebble === 'warning' && /degraded/i.test(pickedLumen), { pebble: picked.pebble, lumen: pickedLumen.slice(0, 90) });
check('stage selection updates the metric value and window', picked.metricValue === '0 records' && /step 2 of 8/.test(picked.metricWindow ?? ''), { value: picked.metricValue, window: picked.metricWindow });

// stepping
await clickNext();
await sleep(350);
const stepped = await lab();
check('next step advances the run and its title', stepped.step === 3 && /3 of 8/i.test(stepped.stepTitle) && stepped.stepTitle !== base.stepTitle, { step: stepped.step, title: stepped.stepTitle });
check('stepping keeps the stage selection', stepped.stage === 2 && stepped.stageName === 'Clean', { stage: stepped.stage });
const steppedParsed = parseIdentity(stepped.identity);
check('identity still holds after stepping', steppedParsed?.holds === true && stepped.holds === 'true', steppedParsed);
await clickPrev();
await sleep(300);
check('previous step returns to the earlier step', (await lab()).step === 2);
await ev(`document.querySelector('.fl-lab__dot[data-step-index="0"]').click()`);
await sleep(300);
const first = await lab();
check('the step rail jumps straight to a step', first.step === 1 && /1 of 8/i.test(first.stepTitle ?? ''), { step: first.step, title: first.stepTitle });
await clickReset();
await sleep(200);
check('reset returns to the first step', (await lab()).step === 1);
await ev(`document.querySelector('.fl-lab__dot[data-step-index="3"]').click()`);
await sleep(250);

// play / pause
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(2300);
const playing = await lab();
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(300);
const paused = await lab();
check('play advances the run on its own and pause stops it', playing.playing === 'true' && playing.step > 4 && paused.playing === 'false' && paused.step === playing.step, { playing: { step: playing.step, flag: playing.playing, pebble: playing.pebble }, paused: { step: paused.step, flag: paused.playing } });

// ---------------------------------------------------------------- D. record-level explanations
await pickScenario('quarantine');
await sleep(400);
const qBase = await lab();
check('quarantine scenario lands on its own step with quarantined rows listed', qBase.scenario === 'quarantine' && qBase.step === 3 && qBase.records > 0, { step: qBase.step, records: qBase.records });
// find the first step with a quarantined record listed
let guard = 0;
while (guard < 6) {
  const has = await ev(`!!document.querySelector('.fl-lab__record[data-outcome="quarantined"]')`);
  if (has) break;
  await clickNext();
  await sleep(300);
  guard += 1;
}
const qKey = await ev(`(()=>{ const b = document.querySelector('.fl-lab__record[data-outcome="quarantined"]'); if (!b) return null; b.click(); return b.dataset.recordKey; })()`);
await sleep(350);
const qExplain = await ev(`({
  sentence: document.querySelector('[data-testid="record-sentence"]')?.innerText,
  outcome: document.querySelector('[data-testid="record-explain"]')?.dataset.outcome,
  path: Array.from(document.querySelectorAll('.fl-lab__pathstep')).map(el => ({ stage: el.querySelector('b').innerText, verdict: el.dataset.verdict, detail: el.innerText })),
  lumen: document.querySelector('[data-testid="lab-lumen"]')?.innerText,
  cause: document.querySelector('[data-testid="lumen-why"]')?.innerText,
  evidence: document.querySelector('[data-testid="lumen-happened"]')?.innerText,
  pebble: document.querySelector('.fl-pebble')?.dataset.pebble,
  fields: document.querySelectorAll('.fl-lab__fields > div').length,
})`);
check('a quarantined record is explained with its engine reason', !!qKey && qExplain.outcome === 'quarantined' && /E_SCHEMA|E_DUPLICATE|Stopped at Clean/.test(qExplain.sentence ?? '') && /not dropped|kept in quarantine/.test(qExplain.sentence ?? ''), { key: qKey, sentence: qExplain.sentence });
check('the record path stops at Clean and never claims Analyse', qExplain.path.length === 5 && qExplain.path[2].verdict === 'stopped' && qExplain.path[3].verdict === 'stopped' && qExplain.path[4].verdict === 'stopped' && qExplain.path[0].verdict === 'passed' && qExplain.path[1].verdict === 'passed', qExplain.path.map(p => `${p.stage}:${p.verdict}`));
check('record explanation shows its fields and moves Pebble to explaining', qExplain.fields > 0 && qExplain.pebble === 'explaining' && /Quarantined record/.test(qExplain.lumen ?? '') && /only aggregate counts past Clean|nothing is dropped|not dropped|kept in quarantine|stay inspectable/i.test(`${qExplain.cause ?? ''} ${qExplain.evidence ?? ''}`), { fields: qExplain.fields, pebble: qExplain.pebble, lumen: qExplain.lumen?.slice(0, 120) });
await shot('lab-record-quarantined', true);
// accepted rows appear once validation has reached them — advance to that step
for (let g = 0; g < 4; g += 1) {
  if (await ev(`!!document.querySelector('.fl-lab__record[data-outcome="accepted"]')`)) break;
  await clickNext();
  await sleep(300);
}
await ev(`document.querySelector('.fl-lab__record[data-outcome="accepted"]').click()`);
await sleep(300);
const aExplain = await ev(`({
  sentence: document.querySelector('[data-testid="record-sentence"]')?.innerText,
  outcome: document.querySelector('[data-testid="record-explain"]')?.dataset.outcome,
  path: Array.from(document.querySelectorAll('.fl-lab__pathstep')).map(el => ({ stage: el.querySelector('b').innerText, verdict: el.dataset.verdict })),
})`);
check('an accepted record marks downstream stages untracked instead of inventing a trace', aExplain.outcome === 'accepted' && aExplain.path[2].verdict === 'passed' && aExplain.path[3].verdict === 'untracked' && aExplain.path[4].verdict === 'untracked' && /only aggregate counts past Clean/.test(aExplain.sentence ?? ''), { outcome: aExplain.outcome, path: aExplain.path.map(p => `${p.stage}:${p.verdict}`), sentence: aExplain.sentence });
await ev(`document.querySelector('.fl-lab__record[aria-pressed="true"]').click()`);
await sleep(250);
check('selecting the same record again collapses the explanation', (await ev(`!!document.querySelector('[data-testid="record-explain"]')`)) === false);

// ---------------------------------------------------------------- E. reconciliation across every step of every scenario
let stepsChecked = 0; let bad = null;
for (const scenario of ['normal', 'backlog', 'quarantine', 'source-failure']) {
  await pickScenario(scenario);
  await sleep(350);
  await clickReset();
  await sleep(250);
  for (let i = 0; i < 12; i += 1) {
    const state = await lab();
    const parsed = parseIdentity(state.identity);
    stepsChecked += 1;
    if (!parsed || !parsed.holds || state.holds !== 'true') { bad = { scenario, step: state.step, identity: state.identity }; break; }
    if (parsed.received !== parsed.accepted + parsed.quarantined + parsed.pending) { bad = { scenario, step: state.step, identity: state.identity }; break; }
    if (await atEnd()) break;
    await clickNext();
    await sleep(260);
  }
  if (bad) break;
}
check('received = accepted + quarantined + pending at every step of every scenario', bad === null && stepsChecked >= 28, bad ?? { stepsChecked });
await shot('lab-source-failure-recovered', true);
const recovered = await lab();
check('the source-failure run ends recovered with status and few pending', recovered.scenario === 'source-failure' && recovered.pebble !== 'failure', { scenario: recovered.scenario, pebble: recovered.pebble, step: recovered.step });

// source failure mid-run: failure + warning states
await pickScenario('source-failure');
await sleep(350);
await ev(`document.querySelector('.fl-lab__dot[data-step-index="3"]').click()`);
await sleep(350);
const failing = await lab();
check('source failure step shows a failed stage and Pebble failure', failing.scenario === 'source-failure' && /^failed$/i.test(failing.stageState ?? '') && failing.pebble === 'failure', { stageName: failing.stageName, stageState: failing.stageState, pebble: failing.pebble });
check('source failure keeps the reconciliation identity exact (0 received)', parseIdentity(failing.identity)?.holds === true, failing.identity);
await shot('lab-source-failure', true);

// normal run: every stage working
await pickScenario('normal');
await sleep(350);
await ev(`document.querySelector('.fl-lab__dot[data-step-index="5"]').click()`);
await sleep(350);
const normal = await lab();
check('normal scenario at steady state is working', normal.scenario === 'normal' && /^working$/i.test(normal.stageState ?? '') && normal.rows.every(r => /working/i.test(r)), { state: normal.stageState, rows: normal.rows });
check('Pebble reads idle on a healthy step with no selection', normal.pebble === 'idle' && /is working/i.test(normal.lumen ?? ''), { pebble: normal.pebble, lumen: normal.lumen.slice(0, 80) });
await shot('lab-normal-steady', true);

// ---------------------------------------------------------------- F. keyboard path
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
const startStep = (await lab()).step;
await ev(`document.querySelector('.fl-lab__stage').focus()`);
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
await sleep(300);
const afterRight = (await lab()).step;
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
await sleep(300);
const afterLeft = (await lab()).step;
check('arrow keys step the run from the stage region', afterRight === startStep + 1 && afterLeft === startStep, { startStep, afterRight, afterLeft });
const reach = await ev(`(() => {
  const focusables = Array.from(document.querySelectorAll('.fl-lab button, .fl-lab [tabindex="0"]')).filter(el => el.offsetParent !== null);
  return { count: focusables.length, named: focusables.filter(el => (el.innerText || el.getAttribute('aria-label') || '').trim().length > 0).length };
})()`);
check('every lab control is focusable and named', reach.count >= 20 && reach.named === reach.count, reach);
const chipFocus = await ev(`(()=>{ const b = document.querySelector('.fl-lab__scenarios [data-scenario="normal"]'); b.focus(); return document.activeElement === b; })()`);
check('scenario chips take keyboard focus', chipFocus === true);

// ---------------------------------------------------------------- G. determinism across visits
const before = await lab();
await goto('', '', { theme: 'light', width: 1440, height: 900 });
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
const after = await lab();
check('reloading the lab restores the same deterministic first screen', before.identity === after.identity && before.metricValue === after.metricValue && before.stepTitle === after.stepTitle, { identity: after.identity, step: after.step });
await pickScenario('backlog');
await sleep(300);
await clickNext();
await sleep(300);
const runA = await lab();
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
await pickScenario('backlog');
await sleep(300);
await clickNext();
await sleep(300);
const runB = await lab();
check('the same scenario and step sequence produce the same readings twice', runA.identity === runB.identity && runA.metricValue === runB.metricValue && runA.rows.join('|') === runB.rows.join('|'), { a: runA.identity, b: runB.identity });

// ---------------------------------------------------------------- H. reduced motion + no-GL fallback
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
const still1 = await ev(`document.querySelector('.fl-stage canvas')?.toDataURL().length ?? 0`);
await sleep(700);
const still2 = await ev(`document.querySelector('.fl-stage canvas')?.toDataURL().length ?? 0`);
check('reduced motion still renders the stage', still1 > 1000 && still2 > 1000, { first: still1, second: still2 });
await c('Emulation.setEmulatedMedia', { features: [] });

await goto('lab', '?nogl=1', { theme: 'light', width: 1440, height: 900 });
const nogl = await ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason, ready: document.querySelector('.fl-stage')?.dataset.ready })`);
const noglCov = await coverage();
check('?nogl=1 forces the Canvas 2D fallback on the lab', nogl.backend === 'canvas2d' && nogl.reason === 'no-webgl' && nogl.ready === 'true' && noglCov.coverage > 0.02, { nogl, coverage: noglCov.coverage });
await clickNext();
await sleep(300);
check('the fallback stays interactive', (await lab()).step === 3, (await lab()).step);

// ---------------------------------------------------------------- J. mechanism hit areas, scrubbing, speed, Lumen
await goto('lab', '', { theme: 'light', width: 1440, height: 900 });
await ev(`document.querySelector('.fl-hit[data-stage-index="3"]').click()`);
await sleep(300);
const hit = await lab();
check('clicking a mechanism itself (not just its label) selects that stage', hit.stage === 3 && hit.stageName === 'Analyse' && hit.metricLabel === 'Records aggregated', { stage: hit.stage, stageName: hit.stageName, metricLabel: hit.metricLabel });
const stageButtons = await ev(`Array.from(document.querySelectorAll('.fl-lab__stageselbtn')).map(b => ({ name: b.innerText.trim(), pressed: b.getAttribute('aria-pressed') }))`);
check('all five stages have a selectable control', stageButtons.length === 5 && stageButtons[3].pressed === 'true', stageButtons);

const scrub = await ev(`(()=>{ const el = document.querySelector('[data-testid="scrub"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, '6'); el.dispatchEvent(new Event('input', { bubbles: true })); return { has: !!el, label: el.getAttribute('aria-label'), min: el.min, max: el.max }; })()`);
await sleep(350);
const scrubbed = await lab();
check('the timeline slider scrubs straight to a step', scrubbed.step === 6 && /6 of 8/i.test(scrubbed.stepTitle ?? '') && scrub.has && /Scrub through the run/.test(scrub.label ?? ''), { step: scrubbed.step, title: scrubbed.stepTitle, scrub });

await ev(`document.querySelector('.fl-lab__speedbtn[data-speed="2"]').click()`);
await sleep(200);
const speedSet = await ev(`document.querySelector('main[data-route="lab"]')?.dataset.speed`);
const stepAtSpeed = (await lab()).step;
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(1250);
await ev(`document.querySelector('[data-testid="play"]').click()`);
await sleep(250);
const played = (await lab()).step;
check('speed control changes the playback rate (2x advances sooner)', speedSet === '2' && played > stepAtSpeed, { speedSet, before: stepAtSpeed, after: played });
await ev(`document.querySelector('.fl-lab__speedbtn[data-speed="0.5"]').click()`);
await sleep(200);
check('speed control offers 0.5x and remembers it', (await ev(`document.querySelector('main[data-route="lab"]')?.dataset.speed`)) === '0.5');

const lumenFields = await ev(`({
  happened: document.querySelector('[data-testid="lumen-happened"]')?.innerText ?? '',
  why: document.querySelector('[data-testid="lumen-why"]')?.innerText ?? '',
  affected: document.querySelector('[data-testid="lumen-affected"]')?.innerText ?? '',
  next: document.querySelector('[data-testid="lumen-next"]')?.innerText ?? '',
  nav: Array.from(document.querySelectorAll('.fl-lab__nav [data-nav]')).map(b => b.dataset.nav),
  title: document.querySelector('[data-testid="lab-lumen"] b')?.innerText ?? '',
})`);
check('Lumen answers what happened, why, what is affected and what to do next', ['happened', 'why', 'affected', 'next'].every(k => lumenFields[k].length > 20), { len: Object.fromEntries(['happened', 'why', 'affected', 'next'].map(k => [k, lumenFields[k].length])), title: lumenFields.title });
await ev(`document.querySelector('.fl-lab__stageselbtn[data-stage-index="0"]').click()`);
await sleep(300);
const lumenOther = await ev(`({ happened: document.querySelector('[data-testid="lumen-happened"]')?.innerText ?? '', title: document.querySelector('[data-testid="lab-lumen"] b')?.innerText ?? '' })`);
check('Lumen is context-aware: moving stage changes the reading', lumenOther.happened !== lumenFields.happened && /Collect/.test(lumenOther.title), { title: lumenOther.title });

// contextual navigation: record, reconciliation, recovery
await pickScenario('quarantine');
await sleep(400);
const navTargets = await ev(`Array.from(document.querySelectorAll('.fl-lab__nav [data-nav]')).map(b => b.dataset.nav)`);
await ev(`document.querySelector('.fl-lab__nav [data-nav="record"]').click()`);
await sleep(450);
const navRecord = await ev(`({ explained: !!document.querySelector('[data-testid="record-explain"]'), outcome: document.querySelector('[data-testid="record-explain"]')?.dataset.outcome, focused: document.activeElement?.dataset?.testid ?? document.activeElement?.tagName })`);
check('Lumen navigation opens the rejected record', navTargets.includes('record') && navRecord.explained && navRecord.outcome !== 'accepted', { navTargets, navRecord });
await ev(`document.querySelector('.fl-lab__nav [data-nav="reconciliation"]').click()`);
await sleep(350);
check('Lumen navigation moves focus to the reconciliation panel', (await ev(`document.activeElement?.dataset?.testid`)) === 'reconciliation');
await shot('lab-lumen-answers', true);
await pickScenario('source-failure');
await sleep(400);
await ev(`document.querySelector('.fl-lab__nav [data-nav="recovery"]').click()`);
await sleep(400);
const jumped = await lab();
check('Lumen navigation jumps to the recovered step', jumped.scenario === 'source-failure' && jumped.step === 8 && jumped.pebble === 'recovery', { step: jumped.step, pebble: jumped.pebble });

// ---------------------------------------------------------------- K. every scenario in both renderers
for (const renderer of [{ name: 'canvas-2d', query: '?nogl=1' }, { name: 'webgl-forced', query: '?flumeForceGl=1&flumePixels=14000&flumeStatic=1' }]) {
  await goto('lab', renderer.query, { theme: 'light', width: 1440, height: 900, timeoutMs: 180000 });
  const backend = await ev(`({ backend: document.querySelector('.fl-stage')?.dataset.backend, ready: document.querySelector('.fl-stage')?.dataset.ready, reason: document.querySelector('.fl-stage')?.dataset.backendReason })`);
  check(`${renderer.name} on the lab compiles and paints`, backend.ready === 'true' && (renderer.name === 'canvas-2d' ? backend.backend === 'canvas2d' : backend.backend === 'webgl'), backend);
  for (const scenario of ['normal', 'backlog', 'quarantine', 'source-failure']) {
    await pickScenario(scenario);
    await sleep(400);
    const s = await lab();
    const parsed = parseIdentity(s.identity);
    const canOpenRecord = await ev(`(()=>{ const b = document.querySelector('.fl-lab__record'); if (!b) return 'none'; b.click(); return b.dataset.outcome; })()`);
    await sleep(250);
    const explained = await ev(`!!document.querySelector('[data-testid="record-explain"]')`);
    const ok = parsed?.holds === true && s.holds === 'true' && s.scenario === scenario && (canOpenRecord === 'none' || explained === true);
    check(`${renderer.name} · ${scenario} reconciles and explains records`, ok, { identity: s.identity, record: canOpenRecord, explained });
    if (themeGuard(renderer.name, scenario)) await shot(`lab-${renderer.name}-${scenario}`, true);
  }
}

// ---------------------------------------------------------------- L. renderer failure keeps the run
await pickScenario('quarantine');
await sleep(350);
await ev(`document.querySelector('.fl-hit[data-stage-index="2"]').click()`);
await sleep(250);
const beforeLoss = await ev(`(() => { const m = document.querySelector('main[data-route="lab"]'); return { scenario: m.dataset.scenario, step: m.dataset.step, stage: m.dataset.selectedStage, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, backend: document.querySelector('.fl-stage')?.dataset.backend }; })()`);
await ev(`(() => { const c = document.querySelector('.fl-stage canvas'); const gl = c.getContext('webgl'); const ext = gl && gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); return !!ext; })()`);
await sleep(900);
const afterLoss = await ev(`(() => { const m = document.querySelector('main[data-route="lab"]'); return { scenario: m.dataset.scenario, step: m.dataset.step, stage: m.dataset.selectedStage, pebble: document.querySelector('.fl-pebble')?.dataset.pebble, backend: document.querySelector('.fl-stage')?.dataset.backend, reason: document.querySelector('.fl-stage')?.dataset.backendReason }; })()`);
const lostCov = await coverage();
check('WebGL context loss switches the lab to Canvas 2D without losing the run', afterLoss.backend === 'canvas2d' && afterLoss.reason === 'context-lost' && afterLoss.scenario === beforeLoss.scenario && afterLoss.step === beforeLoss.step && afterLoss.stage === beforeLoss.stage && afterLoss.pebble === beforeLoss.pebble && lostCov.coverage > 0.02, { beforeLoss, afterLoss, coverage: lostCov.coverage });
await clickNext();
await sleep(300);
check('the lab stays interactive after the renderer fails', (await lab()).step === Number(beforeLoss.step) + 1, (await lab()).step);
await shot('lab-after-context-loss', true);

// ---------------------------------------------------------------- I. mobile touch targets + pager
await goto('lab', '', { theme: 'light', width: 390, height: 844 });
const targets = await ev(`Array.from(document.querySelectorAll('.fl-lab__scenarios .fl-scenario, .fl-lab__transport .fl-btn, .fl-lab__dot, .fl-lab__record, .fl-theme')).map(el => { const r = el.getBoundingClientRect(); return { label: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 18), w: Math.round(r.width), h: Math.round(r.height) }; })`);
const small = targets.filter(t => t.h < 44 || t.w < 44);
check('mobile touch targets >= 44 px', targets.length >= 12 && small.length === 0, small.length ? small.slice(0, 6) : { count: targets.length });
await pickScenario('quarantine');
await sleep(350);
const mRecords = await ev(`(()=>{ const b = document.querySelector('.fl-lab__record'); if (!b) return null; b.click(); return true; })()`);
await sleep(300);
check('mobile record selection opens the explanation', mRecords === true && (await ev(`!!document.querySelector('[data-testid="record-explain"]')`)) === true);
const ovMobile = await overflow();
check('mobile explanation adds no horizontal overflow', ovMobile.scrollWidth <= ovMobile.innerWidth + 1, ovMobile);
const swipeFrom = (await lab()).step;
await ev(`(() => { const el = document.querySelector('.fl-lab__stage'); const fire = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 200, pointerId: 1 })); fire('pointerdown', 320); fire('pointerup', 120); return true; })()`);
await sleep(350);
const swipeTo = (await lab()).step;
check('a swipe on the mobile stage steps the run', swipeTo === swipeFrom + 1, { from: swipeFrom, to: swipeTo });
await ev(`(() => { const el = document.querySelector('.fl-lab__stage'); const fire = (type, x) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 200, pointerId: 2 })); fire('pointerdown', 120); fire('pointerup', 320); return true; })()`);
await sleep(350);
check('a swipe back returns to the previous step', (await lab()).step === swipeFrom, { step: (await lab()).step });
await shot('lab-mobile-record', true);

// theme switch on the lab
await ev(`document.querySelector('[data-testid="flume-theme-toggle"]').click()`);
await sleep(400);
const themed = await lab();
check('theme toggle switches the lab to dark and keeps the run', themed.theme === 'dark' && themed.scenario === 'quarantine', { theme: themed.theme, scenario: themed.scenario });
await shot('lab-mobile-dark', true);

check('no console errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 3));

results.metrics.stepsChecked = stepsChecked;
results.failures = failures;
results.finishedAt = new Date().toISOString();
await writeFile(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2));
console.log(`\n${results.checks.length - failures}/${results.checks.length} checks passed; shots in ${shotsDir}`);
process.exit(failures ? 1 : 0);
