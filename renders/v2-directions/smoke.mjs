/* Functional smoke checks for the Data in Motion prototypes (headless Chromium, local files only). */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8396;
const CDP = 9496;
const CHROME = process.env.CHROME || `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', here], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-directions-smoke-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);
async function waitFor(url, tries = 100) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return; } catch {} await sleep(150); } throw new Error('timeout ' + url); }
await waitFor(`http://127.0.0.1:${PORT}/`);
await waitFor(`http://127.0.0.1:${CDP}/json/version`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'eval failed'); return r.result.value; };
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
const external = [];
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent' && /^https?:\/\/(?!127\.0\.0\.1)/.test(m.params.request.url)) external.push(m.params.request.url); });
const go = async (u) => { await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/${u}` }); await sleep(400); };

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: !!ok, detail });

await go('tidal/landing.html');
await ev(`document.getElementById('trace-failure').click()`);
await sleep(200);
check('tidal landing failure toggles rail state', (await ev(`document.getElementById('flow-state').textContent`)).includes('Degraded'));
check('tidal landing failure shows collect failed', (await ev(`document.querySelector('.station[data-station="collect"]').dataset.state`)) === 'failed');
await ev(`document.querySelector('.station[data-station="store"]').click()`);
check('tidal station select updates explanation', (await ev(`document.getElementById('station-explain').textContent`)).includes('Store'));

await go('prism/pipeline-lab.html');
check('prism lab starts at quarantine step 1', (await ev(`document.querySelector('[data-lab-title]').textContent`)) === 'A batch of 20 rows lands');
check('prism lab step 1 does not show quarantine rows yet', (await ev(`document.querySelector('[data-quarantine-records]').textContent`)).includes('No rejected rows yet'));
await ev(`document.querySelector('[data-lab-next]').click()`);
await sleep(200);
check('prism lab next advances to step 2', (await ev(`document.querySelector('[data-lab-title]').textContent`)) === 'Silver quarantines six rows');
check('prism lab reconciliation accepted/quarantined', (await ev(`document.querySelector('[data-recon="accepted"]').textContent + '/' + document.querySelector('[data-recon="quarantined"]').textContent`)) === '14/6');
check('prism lab stage Clean degraded', (await ev(`document.querySelector('.stage-card[data-stage="clean"]').dataset.state`)) === 'degraded');
await ev(`document.querySelector('[data-scenario-btn="source-failure"]').click()`);
await sleep(150);
check('prism lab scenario switch resets and selects', (await ev(`document.querySelector('.stage-card[data-stage="collect"]').dataset.state`)) === 'working');

await go('transit/lens.html');
await ev(`document.querySelector('[data-lens-state="warning"]').click()`);
check('transit lens warning state updates title', (await ev(`document.querySelector('[data-lens-title]').textContent`)).includes('75% of broker capacity'));
await ev(`document.querySelector('[data-lens-state="failure"]').click()`);
check('transit lens failure state updates companion', (await ev(`document.querySelector('[data-companion]').dataset.state`)) === 'failure');

await go('tidal/architecture.html');
check('ARCH-007 passed finding has no failure-shaped title', !(await ev(`document.body.textContent`)).includes('Destination write is not idempotent'));
await ev(`document.querySelector('[data-node="processor"]').click()`);
check('architecture node selects linked finding', (await ev(`document.querySelector('[data-finding="ARCH-001"]').classList.contains('is-linked')`)) === true);
check('architecture companion follows node state', (await ev(`document.querySelector('[data-companion]').dataset.state`)) === 'warning');

check('no external network requests across smoke pages', external.length === 0, external.join(', '));
console.log(JSON.stringify(checks, null, 1));
cleanup();
process.exit(checks.every((c) => c.ok) ? 0 : 1);
