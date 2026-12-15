/**
 * GNAR-51 local-parity check: with the local runtime answering, the live workspace must
 * behave exactly as before — the ingest probe fires, the dashboard renders, counters match
 * the API, and the runtime explanation never appears.
 *
 * Usage: SITE=http://127.0.0.1:5271 node scripts/workspace-live-parity-check.mjs
 */
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';

const site = process.env.SITE || 'http://127.0.0.1:5271';
const api = process.env.API || 'http://127.0.0.1:8010';
const out = process.env.OUT || '/tmp/gnar51-live';
const cdpPort = process.env.CDP_PORT || '9361';
await mkdir(out, { recursive: true });

const health = await (await fetch(`${api}/health`)).json();
const quality = await (await fetch(`${api}/v3/data-quality`)).json();
const ingest = await (await fetch(`${api}/ingest/state`)).json();

const version = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const events = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.responseReceived' && /\/api\//.test(m.params.response.url)) events.push({ url: m.params.response.url.replace(site, ''), status: m.params.response.status });
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const n = ++id; pending.set(n, { resolve, reject });
  ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const wait = ms => new Promise(r => setTimeout(r, ms));
const { browserContextId } = await c('Target.createBrowserContext', { disposeOnDetach: true });
const { targetId } = await c('Target.createTarget', { url: 'about:blank', browserContextId });
const { sessionId } = await c('Target.attachToTarget', { targetId, flatten: true });
const s = (method, params = {}) => c(method, params, sessionId);
await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable');
await s('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = async (expression, awaitPromise = false) => {
  const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result.value;
};
const shot = async name => { const png = await s('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(png.data, 'base64')); };

const report = { site, api, checkedAt: new Date().toISOString(), apiTruth: { eventCount: health.components.projection.event_count, quarantineCount: health.components.projection.quarantine_count, dataMode: ingest.data_mode, quality } };

// 1. Overview: live dashboard, probe fires, no explanation.
await s('Page.navigate', { url: `${site}/#home` });
await wait(3500);
const home = await ev(`(() => {
  const text = document.body.innerText;
  return {
    route: document.getElementById('root')?.dataset.route,
    explanation: /runs against a local runtime/i.test(text),
    apiDidNotAnswer: text.includes('The API did not answer'),
    modeChip: document.querySelector('.mode')?.getAttribute('data-mode') ?? document.querySelector('.badge')?.textContent?.trim() ?? null,
    variant: document.querySelector('.home')?.dataset.variant ?? null,
    lastInterval: document.querySelector('[data-testid="overview-last-interval"]')?.textContent?.trim() ?? null,
    condition: document.querySelector('[data-testid="overview-condition"]')?.textContent?.trim()?.slice(0, 80) ?? null,
    primary: document.querySelector('[data-testid="overview-primary"]')?.textContent?.trim() ?? null,
    staleBar: Boolean(document.querySelector('[data-testid="freshness-banner"]')),
  };
})()`);
assert.equal(home.route, 'home');
assert.equal(home.explanation, false, 'runtime explanation shown with a live API');
assert.equal(home.apiDidNotAnswer, false);
assert.equal(home.staleBar, false, 'freshness banner with a live API');
assert.ok(['live', 'idle', 'replay'].includes(home.modeChip), `data mode chip is ${home.modeChip}`);
assert.ok(home.primary, 'overview has no primary action');
await shot('live-overview-1440x900');

// 2. Activity: counters match the API response, nothing invented.
await s('Page.navigate', { url: `${site}/#overview` });
await wait(3000);
const activity = await ev(`(() => {
  const nums = Array.from(document.querySelectorAll('main .metric')).map(m => ({ label: m.querySelector('.muted')?.textContent?.trim(), value: m.querySelector('.num')?.textContent?.trim() }));
  return { route: document.getElementById('root')?.dataset.route, explanation: /runs against a local runtime/i.test(document.body.innerText), nums };
})()`);
assert.equal(activity.route, 'overview');
assert.equal(activity.explanation, false);
const retained = activity.nums.find(n => /Silver records retained/.test(n.label ?? ''));
assert.ok(retained, `no retained metric: ${JSON.stringify(activity.nums)}`);
assert.equal(Number(retained.value.replace(/,/g, '')), health.components.projection.event_count, `retained ${retained.value} != API ${health.components.projection.event_count}`);
await shot('live-activity-1440x900');

// 3. Data quality: received/retained and quarantine come from the API.
await s('Page.navigate', { url: `${site}/#quality` });
await wait(3000);
const qualityView = await ev(`(() => ({
  route: document.getElementById('root')?.dataset.route,
  explanation: /runs against a local runtime/i.test(document.body.innerText),
  events: document.querySelector('[data-testid="quality-events"]')?.textContent?.trim() ?? null,
  quarantined: document.querySelector('[data-testid="quality-quarantined"]')?.textContent?.trim() ?? null,
  retriable: document.querySelector('[data-testid="quality-retriable"]')?.textContent?.trim() ?? null,
}))()`);
assert.equal(qualityView.route, 'quality');
assert.equal(qualityView.explanation, false);
assert.equal(Number(qualityView.events.replace(/,/g, '')), quality.total_events, `quality events ${qualityView.events} != API ${quality.total_events}`);
assert.equal(Number(qualityView.quarantined.replace(/,/g, '')), quality.quarantined_total);
assert.equal(Number(qualityView.retriable.replace(/,/g, '')), quality.consumer_total_retriable);
await shot('live-quality-1440x900');

// 4. The ingest probe actually fired and answered 200.
const stateProbes = events.filter(e => e.url === '/api/ingest/state');
assert.ok(stateProbes.length >= 1, `no /api/ingest/state request observed: ${JSON.stringify(events)}`);
assert.ok(stateProbes.every(e => e.status === 200), `ingest probe statuses ${JSON.stringify(stateProbes)}`);

report.home = home;
report.activity = activity;
report.quality = qualityView;
report.requests = events;
await writeFile(`${out}/live-parity.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify({ result: 'pass', home, activity, quality: qualityView, stateProbes: stateProbes.length, requests: events.length }, null, 1));
await c('Target.disposeBrowserContext', { browserContextId });
ws.close();
