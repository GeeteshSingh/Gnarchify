/**
 * Browser harness for the deterministic playground. Walks all four scenarios end to end at
 * 1440x900, screenshots every step, asserts the stage states, the SIMULATION chips, zero
 * backend requests, keyboard operation of every control, reduced-motion behaviour, and axe 0
 * violations plus painted-surface contrast 0 failures in light and dark at 1440 and 390.
 *
 * Requires a Chrome with --remote-debugging-port (CDP default 9512) and the dev server at
 * LIVELENS_FRONTEND_PORT (default 5199). Writes screenshots and a JSON transcript.
 */
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdp = process.env.CHROME_DEVTOOLS || '9512';
const out = process.env.SCREENSHOT_DIR || '/tmp';
const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
let requests = [];
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.url);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
  }
});
// Every CDP round-trip is bounded so a wedged renderer fails the gate loudly instead of
// hanging the CI job forever.
const c = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++id;
  const timer = setTimeout(() => { pending.delete(n); reject(new Error(`CDP ${method} timed out`)); }, 30000);
  pending.set(n, {
    resolve: value => { clearTimeout(timer); resolve(value); },
    reject: error => { clearTimeout(timer); reject(error); },
  });
  ws.send(JSON.stringify({ id: n, method, params }));
});
const ev = async (expression, awaitPromise = false) => {
  const result = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? 'eval failed');
  return result.result.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (selector, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await ev(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return true;
    await wait(30);
  }
  return false;
};
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const shot = async name => {
  const { data } = await c('Page.captureScreenshot', { format: 'png' });
  await writeFile(`${out}/${name}.png`, Buffer.from(data, 'base64'));
};
const fullShot = async name => {
  const metrics = await c('Page.getLayoutMetrics');
  const { width, height } = metrics.cssContentSize;
  const { data } = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
  await writeFile(`${out}/${name}.png`, Buffer.from(data, 'base64'));
};
const setTheme = theme => ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
let navigation = 0;
const navigate = async (hash = '#playground') => { navigation += 1; await c('Page.navigate', { url: `${base}/?h=${navigation}${hash}` }); await wait(900); };
const selectScenario = value => ev(`(() => { const select = document.querySelector('#scenario-select'); select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); return select.value; })()`);
const stageFacts = () => ev(`(() => {
  const states = Object.fromEntries(Array.from(document.querySelectorAll('[data-stage]')).map(el => [el.dataset.stage, el.dataset.stageState]));
  const counts = Object.fromEntries(Array.from(document.querySelectorAll('[data-stage]')).map(el => [el.dataset.stage, Number(el.dataset.count)]));
  const section = document.querySelector('[data-step-index]');
  return { states, counts, index: Number(section.dataset.stepIndex), title: section.dataset.stepTitle, scenario: section.dataset.scenario };
})()`);
const geometry = () => ev(`(() => {
  const box = el => { const r = el.getBoundingClientRect(); return [Number((r.left + scrollX).toFixed(2)), Number((r.top + scrollY).toFixed(2)), Number(r.width.toFixed(2)), Number(r.height.toFixed(2))]; };
  const cards = Array.from(document.querySelectorAll('.pg-stage')).map(box);
  const connectors = Array.from(document.querySelectorAll('.pg-stage:not(:last-child)')).map(el => { const s = getComputedStyle(el, '::after'); return [s.content, s.top, s.right, s.fontSize]; });
  const at = selector => { const el = document.querySelector(selector); return el ? box(el) : null; };
  const atPosition = selector => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return [Number((r.left + scrollX).toFixed(2)), Number((r.top + scrollY).toFixed(2))]; };
  return { cards, flow: at('.pg-flow'), controls: at('.pg-controls'), status: atPosition('[data-playback-status]'), statusRow: at('.pg-status-row'), connectors };
})()`);
const MAX_DELTA = 0.5;
const assertStable = (label, baseline, actual) => {
  const walk = (a, b, path) => {
    if (Array.isArray(a)) { assert.equal(a.length, b.length, `${label}: ${path} count changed`); a.forEach((value, i) => walk(value, b[i], `${path}[${i}]`)); return; }
    if (a && typeof a === 'object') { assert.deepEqual(Object.keys(a), Object.keys(b), `${label}: ${path} keys changed`); for (const key of Object.keys(a)) walk(a[key], b[key], `${path}.${key}`); return; }
    if (typeof a === 'number' && typeof b === 'number') { assert.ok(Math.abs(a - b) <= MAX_DELTA, `${label}: ${path} moved from ${a} to ${b} (delta ${(b - a).toFixed(2)}px)`); return; }
    assert.equal(a, b, `${label}: ${path} changed from ${JSON.stringify(a)} to ${JSON.stringify(b)}`);
  };
  walk(baseline, actual, 'root');
};
const press = async (key, code, windowsVirtualKeyCode, text) => {
  const printable = text === undefined ? {} : { text, unmodifiedText: text };
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode, ...printable });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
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

const audit = async () => {
  await ev(axeSource);
  return ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
};

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const transcript = { base, scenarios: {}, a11y: [], keyboard: {}, reducedMotion: null, requests: [], screenshots: [] };

// 1. Every scenario, walked step by step, with state assertions and per-step screenshots.
requests = [];
await navigate();
const chips = await ev(`(() => ({
  simulation: Array.from(document.querySelectorAll('.pg .tag.example, .pg [data-mode="simulation"], .pg .mode-simulation')).filter(el => /SIMULATION/i.test(el.textContent)).length,
  live: Array.from(document.querySelectorAll('.pg *')).filter(el => el.children.length === 0 && /^LIVE$/.test(el.textContent.trim())).length,
  modeChips: Array.from(document.querySelectorAll('.pg [data-mode]')).map(el => el.dataset.mode)
}))()`);
assert.equal(chips.simulation, 1, `expected exactly one SIMULATION disclosure on the playground, saw ${chips.simulation}`);
assert.equal(chips.live, 0, 'the playground must never say LIVE');
assert.ok(chips.modeChips.every(mode => mode === 'simulation'), 'mode chips are all simulation');

const SCENARIO_NAMES = {
  normal: 'Normal processing',
  'source-failure': 'Source connection failure',
  quarantine: 'Invalid and duplicate records',
  backlog: 'Processing backlog',
};

const scenarioMeta = {
  normal: { final: 'working', expectInactive: true },
  'source-failure': { failedStage: 'collect', final: 'working' },
  quarantine: { degradedStage: 'clean', final: 'working' },
  backlog: { final: 'working' }
};

for (const scenario of ['normal', 'source-failure', 'quarantine', 'backlog']) {
  assert.equal(await selectScenario(scenario), scenario);
  await wait(150);
  const first = await stageFacts();
  assert.equal(first.scenario, scenario);
  assert.equal(first.index, 0);
  await ev(`document.querySelector('[data-control="reset"]').click()`);
  await wait(50);
  const walked = [];
  let sawFailed = false;
  let sawDegraded = false;
  let sawInactive = false;
  let sawBacklog = false;
  let sawSynthetic = false;
  let sawRecorded = false;
  let sawReasonCode = false;
  let sawProvenance = false;
  let geometryBaseline = null;
  const total = Number((await ev(`document.querySelector('[data-playback-status]').textContent`)).match(/of (\d+)/)[1]);
  for (let step = 0; step < total; step += 1) {
    const facts = await stageFacts();
    assert.equal(facts.index, step, `${scenario}: expected step ${step}, saw ${facts.index}`);
    const geom = await geometry();
    if (geometryBaseline === null) geometryBaseline = geom;
    else assertStable(`${scenario} step ${step + 1} vs step 1`, geometryBaseline, geom);
    assert.equal(Object.keys(facts.states).length, 5, 'all five stages render');
    if (Object.values(facts.states).includes('failed')) sawFailed = true;
    if (Object.values(facts.states).includes('degraded')) sawDegraded = true;
    if (Object.values(facts.states).includes('inactive')) sawInactive = true;
    if (facts.counts.collect - facts.counts.deliver >= 100) sawBacklog = true;
    const recordFacts = await ev(`(() => {
      const cells = Array.from(document.querySelectorAll('.data-table td')).map(cell => cell.textContent);
      return {
        synthetic: document.querySelectorAll('.data-table .tag.example').length,
        recorded: document.querySelectorAll('.data-table .tag.recorded').length,
        reasonCode: cells.some(text => /E_[A-Z_]+/.test(text)),
        provenance: cells.some(text => text.includes('evidence/captures/'))
      };
    })()`);
    const equations = await ev(`(() => {
      const recon = document.querySelector('[data-testid="reconciliation"]');
      const origin = document.querySelector('[data-testid="step-origin"]');
      const scopes = Array.from(document.querySelectorAll('[data-counter-scope]')).map(el => el.textContent.trim());
      const scopeNote = document.querySelector('[data-testid="counter-scope-note"]')?.textContent.replace(/\\s+/g, ' ').trim() ?? '';
      return {
        recon: recon ? { received: Number(recon.dataset.received), accepted: Number(recon.dataset.accepted), quarantined: Number(recon.dataset.quarantined), pending: Number(recon.dataset.pending) } : null,
        reconText: recon?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
        detailText: document.querySelector('.pg-detail')?.textContent.replace(/\\s+/g, ' ').trim() ?? '',
        origin: origin ? { arriving: Number(origin.dataset.arriving), recorded: Number(origin.dataset.recorded), synthetic: Number(origin.dataset.synthetic), text: origin.textContent.replace(/\\s+/g, ' ').trim() } : null,
        scopes,
        scopeNote,
      };
    })()`);
    assert.ok(equations.recon, `${scenario}/${step}: reconciliation identity is shown`);
    assert.equal(equations.recon.received, equations.recon.accepted + equations.recon.quarantined + equations.recon.pending, `${scenario}/${step}: received = accepted + quarantined + pending`);
    assert.ok(equations.recon.received >= 0 && equations.recon.accepted >= 0 && equations.recon.quarantined >= 0 && equations.recon.pending >= 0, `${scenario}/${step}: no negative reconciliation term`);
    for (const term of ['received', 'accepted', 'quarantined', 'pending']) {
      assert.ok(equations.reconText.includes(String(equations.recon[term])), `${scenario}/${step}: the rendered identity shows the ${term} number`);
    }
    assert.match(equations.reconText, /records reached Clean =/, `${scenario}/${step}: the identity names the Clean stage it counts`);
    assert.doesNotMatch(equations.reconText, /\bNaN\b|\bundefined\b|\bnull\b/, `${scenario}/${step}: no NaN/undefined in the identity`);
    const PENDING_EXPLANATION = /pending records|waiting at Clean|not yet validated|are pending|left pending|not yet accepted or rejected/i;
    if (equations.recon.pending > 0) {
      assert.match(equations.reconText, PENDING_EXPLANATION, `${scenario}/${step}: pending records are explained while they exist`);
    } else {
      assert.doesNotMatch(equations.detailText, PENDING_EXPLANATION, `${scenario}/${step}: no pending explanation is shown when pending is zero`);
    }
    assert.doesNotMatch(equations.detailText, /\bNaN\b|\bundefined\b/, `${scenario}/${step}: no NaN/undefined in the step detail`);
    assert.ok(equations.origin, `${scenario}/${step}: the per-step origin identity is shown`);
    assert.equal(equations.origin.arriving, equations.origin.recorded + equations.origin.synthetic, `${scenario}/${step}: arriving = recorded + synthetic`);
    const previousCollect = step === 0 ? 0 : walked.at(-1).counts.collect;
    assert.equal(equations.origin.arriving, facts.counts.collect - previousCollect, `${scenario}/${step}: arriving is this step's growth in the collect total`);
    assert.equal(equations.scopes.length, 5, `${scenario}/${step}: each of the five counters has a scope label`);
    assert.ok(equations.scopes.every(scope => scope.length > 0), `${scenario}/${step}: no counter scope is empty`);
    assert.match(equations.scopeNote, /cumulative total/i, `${scenario}/${step}: the counter scope is stated as cumulative`);
    assert.ok(equations.scopeNote.includes(SCENARIO_NAMES[scenario]), `${scenario}/${step}: the scope note names the scenario`);
    if (recordFacts.synthetic > 0) sawSynthetic = true;
    if (recordFacts.recorded > 0) sawRecorded = true;
    if (recordFacts.reasonCode) sawReasonCode = true;
    if (recordFacts.provenance) sawProvenance = true;
    walked.push(facts);
    await ev(`document.querySelector('[data-step-index]').scrollIntoView({ block: 'start' })`);
    await wait(80);
    await shot(`playground-${scenario}-step-${step + 1}-light-1440`);
    transcript.screenshots.push(`playground-${scenario}-step-${step + 1}-light-1440.png`);
    if (step < total - 1) {
      await ev(`document.querySelector('[data-control="step"]').click()`);
      await wait(16);
      assertStable(`${scenario} step ${step + 2} mid-transition`, geometryBaseline, await geometry());
      await wait(260);
      assertStable(`${scenario} step ${step + 2} settled`, geometryBaseline, await geometry());
    }
  }
  const last = walked.at(-1);
  assert.equal(Object.values(last.states).every(state => state === scenarioMeta[scenario].final), true, `${scenario}: final state should be all working`);
  if (scenarioMeta[scenario].expectInactive) assert.ok(sawInactive, 'normal scenario starts with neutral inactive stages');
  if (scenarioMeta[scenario].failedStage) {
    assert.ok(sawFailed, 'source failure reaches a direct failure');
    const outage = walked.find(step => step.states.collect === 'failed');
    assert.ok(outage, 'collect fails directly');
    assert.deepEqual(Object.entries(outage.states).filter(([stage]) => stage !== 'collect').map(([, state]) => state).filter(state => state === 'failed'), [], 'no dependant fails directly');
    assert.ok(Object.values(outage.states).some(state => state === 'degraded'), 'dependants turn amber');
    assert.equal(walked.some(step => Object.values(step.states).every(state => state === 'failed')), false, 'never all-red');
    const midIndex = Math.floor((walked.length - 1) / 2);
    for (const index of [0, midIndex, walked.length - 1]) {
      const stepFacts = walked[index];
      const failed = Object.entries(stepFacts.states).filter(([, state]) => state === 'failed').map(([id]) => id);
      assert.deepEqual(failed.filter(id => id !== 'collect'), [], `source-failure step ${index + 1}: only the root cause may be red`);
      assert.equal(Object.values(stepFacts.states).every(state => state === 'failed'), false, `source-failure step ${index + 1}: never all-red`);
      if (index === midIndex) {
        assert.ok(failed.includes('collect'), `source-failure step ${index + 1}: the root cause is red`);
        const dependants = Object.entries(stepFacts.states).filter(([id]) => id !== 'collect').map(([, state]) => state);
        assert.equal(dependants.every(state => state === 'degraded'), true, `source-failure step ${index + 1}: every dependant is amber, not red`);
      }
    }
  }
  if (scenarioMeta[scenario].degradedStage) assert.ok(sawDegraded, 'quarantine turns clean amber');
  if (scenario === 'backlog') assert.ok(sawBacklog, 'a real backlog forms before draining');
  if (scenario === 'quarantine') {
    assert.ok(sawSynthetic && sawRecorded, 'both origins are labelled');
    assert.ok(sawReasonCode && sawProvenance, 'reason codes and provenance are visible');
    transcript.scenarios[scenario] = { ...transcript.scenarios[scenario], records: { sawSynthetic, sawRecorded, sawReasonCode, sawProvenance } };
  }
  transcript.scenarios[scenario] = { ...transcript.scenarios[scenario], steps: walked.length, sawFailed, sawDegraded, sawBacklog, first: walked[0], last };
}

const backend = [...new Set(requests)].filter(url => url.startsWith('http') && !url.startsWith(base));
assert.deepEqual(backend, [], `playground made requests outside its own static page: ${backend.join(', ')}`);
transcript.requests = [...new Set(requests)].filter(url => url.startsWith(base)).slice(0, 20);
transcript.uniqueRequestHosts = [...new Set([...new Set(requests)].filter(url => url.startsWith('http')).map(url => new URL(url).host))];

// 2. Keyboard operation of every playback control.
requests = [];
await navigate();
await wait(150);
const focusControl = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); return document.activeElement === el; })()`);
const status = () => ev(`document.querySelector('[data-playback-status]').textContent`);

assert.equal(await focusControl('[data-control="toggle"]'), true);
await ev(`document.querySelector('[data-control="step"]').click()`); await wait(60);
await press('Enter', 'Enter', 13, '\r');
await wait(100);
assert.match(await status(), /playing/, 'Enter starts playback');
const toggleLabel = () => ev(`document.querySelector('[data-control="toggle"]').textContent.trim()`);
assert.equal(await toggleLabel(), 'Pause', 'the single control reads Pause while playing');

assert.equal(await focusControl('[data-control="toggle"]'), true);
await press('Enter', 'Enter', 13, '\r');
await wait(120);
assert.match(await status(), /paused/, 'Enter pauses playback');
assert.equal(await toggleLabel(), 'Resume', 'the single control reads Resume when paused mid-run');

await press(' ', 'Space', 32, ' ');
await wait(120);
assert.match(await status(), /playing/, 'Space resumes playback');
assert.equal(await toggleLabel(), 'Pause', 'resuming returns the control to Pause');

await press('Enter', 'Enter', 13, '\r');
await wait(80);
const beforeStep = (await stageFacts()).index;
assert.equal(await focusControl('[data-control="step"]'), true);
await press('Enter', 'Enter', 13, '\r');
await wait(80);
assert.equal((await stageFacts()).index, beforeStep + 1, 'Enter steps forward');

assert.equal(await focusControl('[data-control="reset"]'), true);
await press(' ', 'Space', 32, ' ');
await wait(80);
assert.equal((await stageFacts()).index, 0, 'Space resets to the first step');
assert.match(await status(), /Step 1 of/, 'reset status is current');

assert.equal(await focusControl('[data-speed="2"]'), true);
await press('Enter', 'Enter', 13, '\r');
await wait(50);
assert.equal(await ev(`document.querySelector('[data-speed="2"]').getAttribute('aria-pressed')`), 'true', 'speed is keyboard selectable');

assert.equal(await focusControl('.pg-scrub-range'), true);
const scrubBefore = (await stageFacts()).index;
const scrubMax = await ev(`Number(document.querySelector('.pg-scrub-range').max)`);
await press('ArrowRight', 'ArrowRight', 39);
await wait(80);
assert.equal((await stageFacts()).index, Math.min(scrubBefore + 1, scrubMax), 'the scrubber steps with the arrow keys');
await press('ArrowLeft', 'ArrowLeft', 37);
await wait(80);
assert.equal((await stageFacts()).index, scrubBefore, 'the scrubber steps back with the arrow keys');

const scenarioBefore = await ev(`document.querySelector('#scenario-select').value`);
assert.equal(await focusControl('#scenario-select'), true);
await press('ArrowDown', 'ArrowDown', 40);
await wait(100);
const scenarioAfter = await ev(`document.querySelector('#scenario-select').value`);
assert.notEqual(scenarioAfter, scenarioBefore, 'the scenario select changes with the keyboard');
assert.equal(await stageFacts().then(f => f.index), 0, 'a scenario change resets to step one');

const focusable = await ev(`(() => Array.from(document.querySelectorAll('[data-control], [data-speed], #scenario-select')).map(el => ({ label: el.dataset.control || el.dataset.speed || 'scenario', tag: el.tagName, tabIndex: el.tabIndex, width: el.getBoundingClientRect().width, disabled: el.disabled })))()`);
assert.ok(focusable.every(el => el.tabIndex !== -1 && el.width > 0), 'every control is focusable and painted');
transcript.keyboard = { stageAfterStep: beforeStep + 1, speed: '2x', scenarioFrom: scenarioBefore, scenarioTo: scenarioAfter, controls: focusable };

// 3. Reduced motion: no flow animation, counts still update.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await navigate();
await selectScenario('normal');
await wait(100);
const reducedBefore = (await stageFacts()).index;
await ev(`document.querySelector('[data-control="toggle"]').click()`);
await wait(1900);
const reduced = await ev(`(() => {
  const tally = document.querySelector('.pg-stage-count strong');
  const stage = document.querySelector('[data-stage="collect"]');
  return {
    tallyAnimation: tally ? getComputedStyle(tally).animationName : 'none',
    connectorAnimation: getComputedStyle(stage, '::after').animationName,
    index: Number(document.querySelector('[data-step-index]').dataset.stepIndex),
  };
})()`);
assert.equal(reduced.tallyAnimation, 'none', 'reduced motion disables the record tick');
assert.equal(reduced.connectorAnimation, 'none', 'reduced motion leaves the connector static');
assert.ok(reduced.index > reducedBefore, 'counts and steps still advance under reduced motion');
transcript.reducedMotion = { before: reducedBefore, ...reduced };
await c('Emulation.setEmulatedMedia', { features: [] });

// 4. axe and painted contrast, both themes and viewports, on a step with amber and red states.
for (const [viewport, width, height, mobile] of [['1440', 1440, 900, false], ['390', 390, 844, true]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  for (const theme of ['light', 'dark']) {
    await navigate();
    await setTheme(theme);
    await selectScenario('source-failure');
    for (let i = 0; i < 3; i += 1) { await ev(`document.querySelector('[data-control="step"]').click()`); await wait(30); }
    await wait(150);
    const contrast = await ev(CONTRAST_PROBE);
    const result = await audit();
    const overflow = await ev('document.documentElement.scrollWidth > innerWidth + 1');
    assert.deepEqual(contrast.failures, [], `${theme}/${viewport} painted contrast failures: ${JSON.stringify(contrast.failures)}`);
    assert.deepEqual(result.violations, [], `${theme}/${viewport} axe violations: ${JSON.stringify(result.violations)}`);
    assert.equal(overflow, false, `${theme}/${viewport} horizontal overflow`);
    transcript.a11y.push({ theme, viewport, contrastFailures: contrast.failures.length, measured: contrast.measured, axeViolations: result.violations.length, overflow });
  }
}

// 5. Evidence screenshots per scenario, theme and viewport (final step, full page).
for (const [viewport, width, height, mobile] of [['1440', 1440, 900, false], ['390', 390, 844, true]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  for (const theme of ['light', 'dark']) {
    for (const scenario of ['normal', 'source-failure', 'quarantine', 'backlog']) {
      await navigate();
      await setTheme(theme);
      await selectScenario(scenario);
      const total = Number((await ev(`document.querySelector('[data-playback-status]').textContent`)).match(/of (\d+)/)[1]);
      let layoutBaseline = await geometry();
      transcript.geometry = transcript.geometry ?? [];
      transcript.geometry.push({ viewport, theme, scenario, steps: total });
      for (let i = 0; i < total; i += 1) {
        assertStable(`${theme}/${viewport}/${scenario} step ${i + 1}`, layoutBaseline, await geometry());
        if (i < total - 1) { await ev(`document.querySelector('[data-control="step"]').click()`); await wait(15); }
      }
      await wait(120);
      const name = `playground-${scenario}-${theme}-${viewport}`;
      await fullShot(name);
      transcript.screenshots.push(`${name}.png`);
    }
  }
}

// 6. Landing stage: a reserved EVENT badge slot in all five cards, and the same geometry
// through every hero step and through the Degrade Clean toggle in both directions.
const landingGeometry = () => ev(`(() => {
  const box = el => { const r = el.getBoundingClientRect(); return [Number((r.left + scrollX).toFixed(2)), Number((r.top + scrollY).toFixed(2)), Number(r.width.toFixed(2)), Number(r.height.toFixed(2))]; };
  const cards = Array.from(document.querySelectorAll('.hero-demo .stage')).map(box);
  const connectors = Array.from(document.querySelectorAll('.hero-demo .stage:not(:last-child)')).map(el => { const s = getComputedStyle(el, '::after'); return [s.content, s.top, s.right, s.fontSize]; });
  const at = selector => { const el = document.querySelector(selector); return el ? box(el) : null; };
  const atPosition = selector => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return [Number((r.left + scrollX).toFixed(2)), Number((r.top + scrollY).toFixed(2))]; };
  return { cards, connectors, controls: at('.hero-demo-controls'), status: atPosition('[data-demo-status]'), flow: at('.hero-demo .pipeline-flow') };
})()`);
const badgeSlots = () => ev(`(() => {
  const slots = Array.from(document.querySelectorAll('.hero-demo [data-event-slot]'));
  return {
    count: slots.length,
    overflow: slots.map(slot => {
      const badge = slot.querySelector('.stage-event');
      if (!badge) return 999;
      const s = slot.getBoundingClientRect(), b = badge.getBoundingClientRect();
      return Number(Math.max(s.left - b.left, b.right - s.right, s.top - b.top, b.bottom - s.bottom).toFixed(2));
    }),
  };
})()`);
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
for (const [viewport, width, height, mobile] of [['1440', 1440, 900, false], ['390', 390, 844, true]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  for (const theme of ['light', 'dark']) {
    await navigate('#landing');
    await setTheme(theme);
    await wait(150);
    const slots = await badgeSlots();
    assert.equal(slots.count, 5, `${theme}/${viewport}: every pipeline card reserves an EVENT badge slot`);
    assert.ok(slots.overflow.every(value => value <= 0.5), `${theme}/${viewport}: an EVENT badge overflows its slot by ${JSON.stringify(slots.overflow)}`);
    const baseline = await landingGeometry();
    for (let step = 0; step < 5; step += 1) {
      assertStable(`${theme}/${viewport} landing step ${step + 1}`, baseline, await landingGeometry());
      if (step < 4) { await ev(`document.querySelector('.hero-demo [data-control="step"]').click()`); await wait(40); }
    }
    await ev(`document.querySelector('.hero-demo [data-control="degrade"]').click()`); await wait(60);
    assertStable(`${theme}/${viewport} landing degraded`, baseline, await landingGeometry());
    assert.equal((await badgeSlots()).count, 5, `${theme}/${viewport}: slots survive the degraded state`);
    await ev(`document.querySelector('.hero-demo [data-control="degrade"]').click()`); await wait(60);
    assertStable(`${theme}/${viewport} landing restored`, baseline, await landingGeometry());
    transcript.a11y.push({ theme, viewport, landingLayout: 'stable', eventSlots: 5 });
  }
}
await c('Emulation.setEmulatedMedia', { features: [] });

// 7. Motion system (GNAR-57): pressed feedback, in-place selection, event movement, the
// validation flash, instant scrubbing and the reduced-motion collapse. Every transition is
// sampled during and after it runs, so a moving layout would be caught mid-flight, not only
// at rest. Geometry (stage cards, connectors, controls, status line) must stay put throughout.
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const motion = {};

// 7a. Pressed feedback: a real :active state nudges <=1px with no reflow.
await navigate('#playground');
await wait(150);
const pressTarget = await ev(`(() => { const b = document.querySelector('.pg-stage-btn'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
await c('Input.dispatchMouseEvent', { type: 'mousePressed', x: pressTarget.x, y: pressTarget.y, button: 'left', clickCount: 1 });
await wait(180);
motion.pressedTransform = await ev(`getComputedStyle(document.querySelector('.pg-stage-btn')).transform`);
await c('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pressTarget.x, y: pressTarget.y, button: 'left', clickCount: 1 });
await wait(180);
motion.restTransform = await ev(`getComputedStyle(document.querySelector('.pg-stage-btn')).transform`);
assert.match(motion.pressedTransform, /0\.5\)$/, 'a pressed stage control nudges down 0.5px without reflow');
assert.equal(motion.restTransform, 'none', 'the pressed transform releases when the pointer lifts');

// 7b. In-place selection: the ring eases at ~standard duration without moving anything.
await ev(`document.querySelectorAll('.pg-stage-btn')[2].click()`);
await wait(30);
motion.selection = await ev(`(() => { const li = document.querySelectorAll('.pg-stage')[2]; const b = li.querySelector('.pg-stage-btn'); const s = getComputedStyle(b); return { selected: li.classList.contains('is-selected'), duration: s.transitionDuration, properties: s.transitionProperty }; })()`);
assert.equal(motion.selection.selected, true, 'the clicked stage is selected');
assert.match(motion.selection.duration, /0\.18s/, 'the selection eases at ~standard (180ms) duration');
assert.match(motion.selection.properties, /box-shadow/, 'the selection transition animates the ring, never layout');

// 7c. Instant scrubbing: input to visual response stays at frame time; the handle has no transition.
const scrub = await ev(`(async () => {
  const range = document.querySelector('.pg-scrub-range');
  const label = document.querySelector('[data-step-index]');
  const before = Number(label.dataset.stepIndex);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const t0 = performance.now();
  setter.call(range, range.max);
  range.dispatchEvent(new Event('input', { bubbles: true }));
  range.dispatchEvent(new Event('change', { bubbles: true }));
  await Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), new Promise(r => setTimeout(r, 800))]);
  const after = Number(label.dataset.stepIndex);
  return { before, after, ms: Number((performance.now() - t0).toFixed(1)), transition: getComputedStyle(range).transitionDuration };
})()`, true);
assert.notEqual(scrub.after, scrub.before, 'the scrub advances the step');
assert.equal(scrub.transition, '0s', 'the scrub handle carries no transition');
assert.ok(scrub.ms <= 50, `scrub input -> visual response is frame time, saw ${scrub.ms}ms`);
motion.scrub = scrub;

// 7d. Event movement on a genuine advance: the marker animates in; card boxes do not move.
const landingMotionGeometry = () => ev(`(() => {
  const box = el => { const r = el.getBoundingClientRect(); return [Number((r.left + scrollX).toFixed(2)), Number((r.top + scrollY).toFixed(2)), Number(r.width.toFixed(2)), Number(r.height.toFixed(2))]; };
  const controls = document.querySelector('.hero-demo-controls');
  return { cards: Array.from(document.querySelectorAll('.hero-demo .stage')).map(box), controls: controls ? box(controls) : null };
})()`);
await navigate('#landing');
await wait(250);
const landingBase = await landingMotionGeometry();
await ev(`document.querySelector('.hero-demo [data-control="step"]').click()`);
await waitFor('.stage-event[data-event-marker="active"]', 600);
await wait(10);
motion.eventAnimation = await ev(`getComputedStyle(document.querySelector('.stage-event[data-event-marker="active"]')).animationName`);
assertStable('landing event movement mid-transition', landingBase, await landingMotionGeometry());
await wait(300);
assertStable('landing event movement settled', landingBase, await landingMotionGeometry());
assert.equal(motion.eventAnimation, 'stage-event-in', 'the event marker animates into its new stage on a genuine advance');

// 7e. Validation results flash a colour-only highlight when a fresh report is evaluated.
await navigate('#playground/architecture');
await wait(150);
await ev(`document.querySelector('.cw-starters .starter').click()`);
await wait(20);
motion.validationFlash = await ev(`getComputedStyle(document.querySelector('.result-counts')).animationName`);
assert.equal(motion.validationFlash, 'flash-highlight', 'a fresh validation flashes its result counters');

// 7f. prefers-reduced-motion: every animation above becomes instant.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await navigate('#playground');
await wait(150);
motion.reduced = await ev(`(() => {
  const b = document.querySelector('.pg-stage-btn');
  const r = document.querySelector('.pg-scrub-range');
  return { stageTransition: getComputedStyle(b).transitionDuration, scrubTransition: getComputedStyle(r).transitionDuration };
})()`);
assert.equal(motion.reduced.stageTransition, '0s', 'reduced motion removes the selection/press transition');
await navigate('#landing');
await waitFor('.stage-event', 3000);
motion.reduced.eventAnimation = await ev(`getComputedStyle(document.querySelector('.stage-event')).animationName`);
assert.equal(motion.reduced.eventAnimation, 'none', 'reduced motion removes the event movement');
await c('Emulation.setEmulatedMedia', { features: [] });
transcript.motion = motion;

await writeFile(`${out}/playground-harness-transcript.json`, JSON.stringify(transcript, null, 1));
console.log(JSON.stringify(transcript, null, 1));
ws.close();
