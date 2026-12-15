/**
 * GNAR-51 check: on a host with no API behind it, the Engineering Workspace must explain
 * the local runtime — real commands, the recorded-run action, diagnostics, and no failing
 * dashboard — and the public entry link must land on Overview.
 *
 * Usage (chrome already listening on CDP_PORT, built bundle on vite preview):
 *   SITE=http://127.0.0.1:5271 OUT=evidence/gnar51-static_2026-12-15 node scripts/static-workspace-check.mjs
 */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const site = process.env.SITE || 'http://127.0.0.1:5271';
const out = process.env.OUT || '/tmp/gnar51-check';
const cdpPort = process.env.CDP_PORT || '9361';
await mkdir(out, { recursive: true });

const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const n = ++id; pending.set(n, { resolve, reject });
  ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const wait = ms => new Promise(r => setTimeout(r, ms));

async function page(width, height) {
  const { browserContextId } = await c('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await c('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await c('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params = {}) => c(method, params, sessionId);
  await s('Page.enable'); await s('Runtime.enable');
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  const ev = async (expression, awaitPromise = false) => {
    const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed');
    return r.result.value;
  };
  const go = async hash => { await s('Page.navigate', { url: `${site}/${hash}` }); await wait(2800); };
  const shot = async name => { const png = await s('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(png.data, 'base64')); };
  return { s, ev, go, shot, close: () => c('Target.disposeBrowserContext', { browserContextId }) };
}

const FACTS = `(() => {
  const text = document.body.innerText;
  const main = document.querySelector('main');
  return {
    title: document.title,
    route: document.getElementById('root')?.dataset.route ?? null,
    h1: Array.from(document.querySelectorAll('h1')).map(h => h.textContent.trim()),
    panelHeadings: Array.from(document.querySelectorAll('main .panel h2')).map(h => h.textContent.trim()),
    showsExplanation: /runs against a local runtime/i.test(text),
    showsCommands: text.includes('scripts/local_up.py') && text.includes('LIVELENS_PROJECT='),
    showsApiDidNotAnswer: text.includes('The API did not answer'),
    openRecordedHref: Array.from(main.querySelectorAll('a')).find(a => /Open recorded run/i.test(a.textContent))?.getAttribute('href') ?? null,
    recheck: Array.from(main.querySelectorAll('button')).find(b => b.textContent.trim() === 'Recheck') ? 'present' : 'missing',
    retry: Array.from(main.querySelectorAll('button')).some(b => b.textContent.trim() === 'Retry'),
    diagnostics: document.querySelector('[data-testid="runtime-diagnostic"]')?.textContent?.trim() ?? null,
    docRefs: text.includes('docs/STATIC_DEPLOY.md') && text.includes('docs/LOCAL_RUN_CONTRACT.md'),
    alternatives: Array.from(main.querySelectorAll('ul a')).map(a => a.getAttribute('href')),
    measurementZeros: Array.from(document.querySelectorAll('.metric .num, .priority-num')).map(e => e.textContent.trim()).filter(Boolean),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
    focusables: Array.from(main.querySelectorAll('a[href], button')).map(el => (el.getAttribute('href') || el.textContent.trim()).slice(0, 40)),
  };
})()`;

const report = { site, checkedAt: new Date().toISOString(), captures: {}, axe: {} };

for (const [name, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
  const p = await page(width, height);
  await p.go('#home');
  const facts = await p.ev(FACTS);
  assert.equal(facts.route, 'home', 'workspace route identity');
  assert.deepEqual(facts.h1, ['Overview'], 'one h1, the workspace heading');
  assert.equal(facts.showsExplanation, true, 'local-setup explanation missing');
  assert.equal(facts.showsCommands, true, 'real start commands missing');
  assert.equal(facts.showsApiDidNotAnswer, false, 'failing dashboard still shown');
  assert.equal(facts.openRecordedHref, '#replay', 'recorded-run action does not open #replay');
  assert.equal(facts.recheck, 'present', 'no recheck affordance');
  assert.equal(facts.retry, false, 'dead Retry button left behind');
  assert.ok(/\/api\/ingest\/state — .+/.test(facts.diagnostics ?? ''), `diagnostics missing: ${facts.diagnostics}`);
  assert.equal(facts.docRefs, true, 'repo docs not named');
  assert.deepEqual(facts.alternatives.sort(), ['#playground', '#playground/architecture', '#replay'], 'public alternatives missing');
  assert.deepEqual(facts.measurementZeros, [], 'measurement-looking values rendered without a runtime');
  assert.ok(facts.overflow <= 1, `horizontal overflow ${facts.overflow}`);
  assert.ok(facts.focusables.includes('#replay') && facts.focusables.some(f => f === 'Recheck'), 'actions are not keyboard reachable');

  await p.ev(axeSource);
  const axe = await p.ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id)}))`, true);
  assert.deepEqual(axe.violations, [], `axe ${JSON.stringify(axe.violations)}`);

  // Recheck re-probes without navigating away.
  await p.ev(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === 'Recheck').click()`);
  await wait(800);
  const still = await p.ev(`({ route: document.getElementById('root')?.dataset.route, explanation: /runs against a local runtime/i.test(document.body.innerText) })`);
  assert.equal(still.route, 'home');
  assert.equal(still.explanation, true, 'recheck dropped the explanation while the runtime is still absent');

  await p.shot(`workspace-runtime-required-${name}`);
  report.captures[name] = facts;
  report.axe[name] = axe;
  await p.close();
}

// The public entry link must open Overview, not Activity.
{
  const p = await page(1440, 900);
  await p.go('');
  const href = await p.ev(`Array.from(document.querySelectorAll('a')).find(a => /Open Engineering Workspace/.test(a.textContent))?.getAttribute('href') ?? null`);
  assert.equal(href, '#home', `workspace entry link is ${href}`);
  await p.ev(`Array.from(document.querySelectorAll('a')).find(a => /Open Engineering Workspace/.test(a.textContent)).click()`);
  await wait(2800);
  const landed = await p.ev(`({ route: document.getElementById('root')?.dataset.route, h1: document.querySelector('h1')?.textContent.trim() })`);
  assert.equal(landed.route, 'home', 'entry link route');
  assert.equal(landed.h1, 'Overview', 'entry link heading');
  await p.shot('workspace-entry-overview-1440x900');
  report.entry = { href, ...landed };

  // The recorded replay stays fully static and unaffected.
  await p.go('#replay');
  const replay = await p.ev(`({ route: document.getElementById('root')?.dataset.route, state: document.querySelector('[data-replay-state]')?.getAttribute('data-replay-state') ?? null, explanation: /runs against a local runtime/i.test(document.body.innerText) })`);
  assert.equal(replay.route, 'replay');
  assert.equal(replay.explanation, false, 'replay route must not show the runtime explanation');
  await p.shot('replay-unaffected-1440x900');
  report.replay = replay;
  await p.close();
}

await writeFile(`${out}/static-workspace-check.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ result: 'pass', ...report }, null, 1));
ws.close();
