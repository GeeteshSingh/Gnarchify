/**
 * QA #1 fix probe — reads the rendered DOM for each P1/P2/P3 item in the GNAR-88 report.
 *
 * Usage: node frontend/scripts/qa1-fix-probe.mjs --base http://127.0.0.1:8464 --out <file.json>
 * It records what it reads; it never decides pass or fail itself.
 */
import { spawn } from 'node:child_process';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => {
  if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]]);
  return pairs;
}, []));
const BASE = (args.base || 'http://127.0.0.1:8464').replace(/\/$/, '');
const OUT = args.out || '';
const CHROME = process.env.CHROME || 'google-chrome';
const CDP = Number(process.env.PROBE_CDP || 9673);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/qa1-probe-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { try { chrome.kill(); } catch { /* gone */ } });
async function waitHttp(url, tries = 100) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return true; } catch { /* wait */ } await sleep(200); } return false; }
if (!(await waitHttp(`http://127.0.0.1:${CDP}/json`))) throw new Error('chrome did not expose CDP');
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { const entry = pending.get(message.id); pending.delete(message.id); message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'eval failed');
  return result.result.value;
};
await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
const setViewport = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
async function goto(hash, width = 1440, height = 900, settle = 2400) {
  await setViewport(width, height);
  await send('Page.navigate', { url: `${BASE}/?p=${Date.now()}#${hash}` });
  await sleep(settle);
}

const results = { base: BASE, startedAt: new Date().toISOString(), probes: {} };
const record = (name, value) => { results.probes[name] = value; console.log(`${name}: ${JSON.stringify(value).slice(0, 240)}`); };

try {
  // P1-1 — no V1 playground links on the landing; the body links stay in the Flume shell
  await goto('', 1440, 900, 2800);
  record('p1-1-landing-links', await ev(`Array.from(document.querySelectorAll('main a[href^="#"]')).map(a => ({ text: a.innerText.trim().slice(0, 46), href: a.getAttribute('href') }))`));

  // P1-1b — #lab?scenario=source-failure selects that scenario
  await goto('lab?scenario=source-failure&nogl=1', 1440, 900, 3000);
  record('p1-1b-lab-scenario-link', await ev(`({ scenario: document.querySelector('main[data-route="lab"]')?.dataset.scenario, step: document.querySelector('main[data-route="lab"]')?.dataset.step, pressed: document.querySelector('.fl-lab__scenarios [data-scenario="source-failure"]')?.getAttribute('aria-pressed') })`));

  // P2-1 — the workspace Lumen structure (static host: the setup state)
  await goto('ws', 1440, 900, 2600);
  record('p2-1-ws-lumen', await ev(`({
    answers: Array.from(document.querySelectorAll('.fl-ws__answers > div')).map(d => d.dataset.answer),
    labels: Array.from(document.querySelectorAll('.fl-ws__answers dt')).map(d => d.innerText),
    bubble: document.querySelector('.fl-ws__lumen .fl-bubble')?.innerText ?? null,
    runtimeState: document.querySelector('main[data-route="ws"]')?.dataset.runtimeState ?? null,
    chip: document.querySelector('[data-testid="mode-chip"]')?.innerText.trim() ?? null,
    setup: !!document.querySelector('[data-testid="ws-local-setup"]'),
    stateBanner: document.querySelector('[data-testid="ws-runtime-state"]')?.innerText.slice(0, 120) ?? null,
  })`));

  // P2-4 — the workspace header at 390 must not clip
  await goto('ws', 390, 844, 2600);
  record('p2-4-ws-head-390', await ev(`(() => {
    const head = document.querySelector('.fl-ws__head');
    const rects = ['.fl-eyebrow', 'h1', '.fl-lead'].map(sel => { const el = head?.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { sel, left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) }; });
    return { innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, rects };
  })()`));

  // P2-5 — a visible navigation at 390
  await goto('lab?nogl=1', 390, 844, 2800);
  record('p2-5-mobile-nav', await ev(`(() => {
    const links = Array.from(document.querySelectorAll('.fl-nav-strip a, .fl-nav a')).map(a => { const r = a.getBoundingClientRect(); return { text: a.innerText.trim(), w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 }; });
    return { links, visibleCount: links.filter(l => l.visible).length };
  })()`));

  // P2-3 — the disclaimer sits on its own surface over the canvas
  await goto('', 1440, 900, 2800);
  record('p2-3-simnote', await ev(`(() => {
    const note = document.querySelector('[data-testid="example-note"]');
    if (!note) return null;
    const r = note.getBoundingClientRect();
    const style = getComputedStyle(note);
    return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), background: style.backgroundColor, position: style.position, zIndex: style.zIndex };
  })()`));

  // P3-3 — body text links meet the target size
  record('p3-3-link-targets', await ev(`Array.from(document.querySelectorAll('main .fl-link')).map(a => { const r = a.getBoundingClientRect(); return { text: a.innerText.trim().slice(0, 36), h: Math.round(r.height) }; })`));

  // P3-4 — tab order starts at the top of the page
  record('p3-4-tab-order', await ev(`(() => {
    const stops = Array.from(document.querySelectorAll('a[href], button, input, select, [tabindex="0"]')).filter(el => el.offsetParent !== null || el.getClientRects().length > 0);
    return stops.slice(0, 6).map(el => ({ tag: el.tagName, text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 34), y: Math.round(el.getBoundingClientRect().top) }));
  })()`));

  // P2-2 — architecture references: anchors only where they resolve
  await goto('architecture', 1440, 900, 3000);
  await ev(`document.querySelectorAll('.finding-group details').forEach(d => { d.open = true; })`);
  await sleep(300);
  record('p2-2-references', await ev(`(() => {
    const anchors = Array.from(document.querySelectorAll('.finding-body a[target="_blank"]')).map(a => a.getAttribute('href'));
    const citations = document.querySelectorAll('[data-reference-kind="citation"]').length;
    return { anchors, anchorCount: anchors.length, wellFormed: anchors.filter(h => /^https:\\/\\/github\\.com\\//.test(h)).length, citations };
  })()`));

  // P2-6 — sources caption names the operator source (static host: setup screen, so read the code path only)
  record('p2-6-sources', await ev(`({ needsRuntime: !!document.querySelector('[data-testid="ws-local-setup"]') })`));
} finally {
  results.finishedAt = new Date().toISOString();
  if (OUT) { await mkdir(path.dirname(OUT), { recursive: true }); await writeFile(OUT, JSON.stringify(results, null, 2)); }
  chrome.kill();
  ws.close();
}
