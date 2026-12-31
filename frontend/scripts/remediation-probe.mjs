/**
 * Remediation probe — the same browser checks against two builds.
 *
 * Usage: node frontend/scripts/remediation-probe.mjs --base <url> --out <file.json>
 *
 * Every probe reads rendered DOM from a real headless Chrome. The point is comparative: run it
 * once against the public build that carries the defect and once against the release candidate,
 * and the same probe must flip. It records what it reads; it never decides pass or fail itself.
 */
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => {
  if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]]);
  return pairs;
}, []));
const BASE = (args.base || 'http://127.0.0.1:8462').replace(/\/$/, '');
const OUT = args.out || '';
const CHROME = process.env.CHROME || 'google-chrome';
const CDP = Number(process.env.PROBE_CDP || 9671);
const WIDTH = 1440;
const HEIGHT = 900;

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', `--window-size=${WIDTH},${HEIGHT}`, `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/remediation-probe-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch { /* already gone */ } };
process.on('exit', cleanup);
async function waitHttp(url, tries = 100) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return true; } catch { /* not up yet */ } await sleep(200); } return false; }
if (!(await waitHttp(`http://127.0.0.1:${CDP}/json`))) throw new Error('chrome did not expose CDP');

const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id);
    pending.delete(message.id);
    message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result);
  }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval failed');
  return result.result.value;
};
await send('Page.enable');
await send('Runtime.enable');

async function goto(hash, settle = 2400) {
  await send('Page.navigate', { url: `${BASE}/?probe=${Date.now()}#${hash}` });
  await sleep(settle);
  await ev(`document.fonts?.ready?.then(() => true)`);
}
async function fresh(hash, settle = 2400) {
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(150);
  await goto(hash, settle);
}

const results = { base: BASE, startedAt: new Date().toISOString(), probes: {} };
function record(name, value) { results.probes[name] = value; console.log(`${name}: ${JSON.stringify(value).slice(0, 220)}`); }

try {
  // 1. Landing — which CTA is primary
  await fresh('', 2600);
  record('landing-cta', await ev(`Array.from(document.querySelectorAll('.fl-cta .fl-btn')).map(b => ({ text: b.innerText.trim(), primary: b.classList.contains('fl-btn--primary') }))`));
  record('landing-hero-height', await ev(`Math.round(document.querySelector('.fl-hero')?.getBoundingClientRect().height ?? -1)`));

  // 2. Lab — records before the validation boundary
  await fresh('lab?nogl=1', 3000);
  await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="normal"]').click()`);
  await sleep(500);
  await ev(`document.querySelector('.fl-lab__dot[data-step-index="0"]')?.click()`);
  await sleep(500);
  record('lab-step1-records', await ev(`({
    step: document.querySelector('main[data-route="lab"]')?.dataset.step,
    recon: document.querySelector('[data-testid="recon-identity"]')?.innerText ?? null,
    rows: Array.from(document.querySelectorAll('.fl-lab__record')).slice(0, 3).map(b => b.innerText.replace(/\\n/g, ' | ')),
    acceptedRows: Array.from(document.querySelectorAll('.fl-lab__record')).filter(b => /\\baccepted\\b/i.test(b.innerText) && !/arrived|pending|waiting/i.test(b.innerText)).length,
  })`));

  // 3. Lab — Lumen structure
  record('lab-lumen-structure', await ev(`({
    answers: Array.from(document.querySelectorAll('.fl-lab__answers > div')).map(d => d.dataset.answer),
    labels: Array.from(document.querySelectorAll('.fl-lab__answers dt')).map(d => d.innerText),
    bubble: document.querySelector('[data-testid="lab-lumen"]')?.innerText ?? null,
  })`));

  // 4. Lab — first viewport reach and the snapshot consistency flag
  record('lab-first-viewport', await ev(`({
    transportTop: Math.round(document.querySelector('.fl-lab__transport')?.getBoundingClientRect().top ?? -1),
    scenarioTop: Math.round(document.querySelector('.fl-lab__scenarios')?.getBoundingClientRect().top ?? -1),
    summaryTop: Math.round(document.querySelector('[data-testid="stage-summary"]')?.getBoundingClientRect().top ?? -1),
    consistent: document.querySelector('main[data-route="lab"]')?.dataset.consistent ?? null,
  })`));

  // 5. Lab — the final frame offers Replay
  await ev(`document.querySelector('.fl-lab__scenarios [data-scenario="normal"]').click()`);
  await sleep(400);
  await ev(`document.querySelector('.fl-lab__dot[data-step-index="6"]')?.click()`);
  await sleep(450);
  record('lab-final-frame', await ev(`({ label: document.querySelector('[data-testid="play"]')?.innerText.trim() ?? null, atEnd: document.querySelector('main[data-route="lab"]')?.dataset.step })`));

  // 6. Architecture checker — bounded batch volume
  await fresh('playground/architecture', 3000);
  await ev(`Array.from(document.querySelectorAll('.cw-starters .starter')).find(b => /Bounded CSV batch/.test(b.innerText))?.click()`);
  await sleep(400);
  await ev(`document.querySelector('.cw-advanced-toggle')?.click()`);
  await sleep(250);
  async function setField(labelText, value) {
    return ev(`(() => {
      const label = Array.from(document.querySelectorAll('label.field-label')).find(l => l.innerText.trim().startsWith(${JSON.stringify(labelText)}));
      if (!label) return false;
      const input = label.querySelector('input');
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  }
  const durationSet = await setField('Batch duration (seconds)', '60');
  const totalSet = await setField('Total events in the batch', '300000');
  await sleep(200);
  await ev(`document.querySelector('.cw-actions button[type="submit"]').click()`);
  await sleep(500);
  record('architecture-bounded-batch', await ev(`({
    durationSet: ${durationSet}, totalSet: ${totalSet},
    executionInput: !!Array.from(document.querySelectorAll('label.field-label')).find(l => /executions per day/i.test(l.innerText)),
    estimates: Array.from(document.querySelectorAll('.estimates .estimate')).map(e => e.innerText.replace(/\\n+/g, ' | ')),
  })`));

  // 7. Architecture route inside the shared shell
  await fresh('architecture', 2800);
  record('architecture-route', await ev(`({
    route: document.querySelector('main')?.dataset.route ?? null,
    flumeHeader: !!document.querySelector('main .fl-top, .fl-top'),
    h1: document.querySelector('h1')?.innerText ?? null,
    notFoundFallback: !!document.querySelector('[data-route="landing"]'),
  })`));

  // 8. Onboarding — the start button label and the sample counts
  await fresh('onboarding?step=3&kind=csv.batch&validated=1', 2600);
  record('onboarding-start', await ev(`({
    button: document.querySelector('[data-action="start"]')?.innerText.trim() ?? null,
    counts: document.querySelector('[data-testid="sample-counts"]')?.innerText.replace(/\\n+/g, ' | ') ?? null,
  })`));

  // 9. Recorded runs — the state chip
  await fresh('ws?view=runs', 2600);
  record('ws-recorded-chip', await ev(`({
    chip: document.querySelector('[data-testid="mode-chip"]')?.innerText.trim() ?? null,
    runtimeState: document.querySelector('[data-testid="mode-chip"]')?.dataset.runtimeState ?? null,
    runtimeBanner: !!document.querySelector('[data-testid="ws-runtime-state"]'),
    recordedBanner: document.querySelector('[data-testid="runs-not-live"]')?.innerText.trim().slice(0, 90) ?? null,
  })`));
} finally {
  results.finishedAt = new Date().toISOString();
  if (OUT) {
    await mkdir(path.dirname(OUT), { recursive: true });
    await writeFile(OUT, JSON.stringify(results, null, 2));
  }
  cleanup();
  ws.close();
}
