/**
 * Five states verified separately, each with an assertion that would fail if the state
 * silently degraded into another one. Run against a populated API for loading/populated/
 * stale/error, and against a frontend pointed at an empty projection for `empty`.
 */
import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5190'}`;
const emptyBase = process.env.LIVELENS_EMPTY_FRONTEND_PORT ? `http://127.0.0.1:${process.env.LIVELENS_EMPTY_FRONTEND_PORT}` : null;

const tabs = await (await fetch('http://localhost:9227/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); let paused = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Fetch.requestPaused') paused.push(m.params.requestId);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const body = () => ev('document.body.innerText');
const results = {};

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

// 1. populated
await c('Page.navigate', { url: `${base}/#overview` });
for (let i = 0; i < 60; i++) { await wait(150); if (await ev(`document.querySelectorAll('.metric').length`) >= 3) break; }
const populated = await ev(`(()=>{const t=document.body.innerText;return {metrics:document.querySelectorAll('.metric').length, chartBars:document.querySelectorAll('rect.bar').length, tableRows:document.querySelectorAll('.chart-table tbody tr').length, hasEmptyCopy:t.includes('No windows recorded')};})()`);
assert(populated.metrics >= 3 && populated.chartBars >= 10 && populated.tableRows >= 10 && !populated.hasEmptyCopy, JSON.stringify(populated));
results.populated = populated;

// 2. loading: a separate frontend points at a stub API that answers after 3 s.
const slowBase = process.env.LIVELENS_SLOW_FRONTEND_PORT ? `http://127.0.0.1:${process.env.LIVELENS_SLOW_FRONTEND_PORT}` : null;
assert(slowBase, 'harness: LIVELENS_SLOW_FRONTEND_PORT is required for the loading state');
await c('Page.navigate', { url: `${slowBase}/#overview` });
for (let i = 0; i < 30; i++) { const t = await body(); if (t.includes('Waiting for the read-only API') || t.includes('did not answer')) break; await wait(100); }
const loading = await ev(`(()=>{const t=document.body.innerText;return {waiting:t.includes('Waiting for the read-only API'), metrics:document.querySelectorAll('.metric').length, alert:!!document.querySelector('[role="alert"]')};})()`);
assert(loading.waiting && loading.metrics === 0, JSON.stringify(loading));
results.loading = loading;
await wait(4000);
const loaded = await ev(`document.querySelectorAll('.metric').length`);
assert(loaded >= 3, 'the slow response never produced metrics after loading');
results.loadingThenLoaded = { metrics: loaded };

// 3. error (API blocked)
await c('Page.navigate', { url: `${base}/#overview?error=1` }); await wait(300);
await c('Network.setBlockedURLs', { urls: ['*api*'] });
await c('Page.reload', { ignoreCache: true }); await wait(2000);
const error = await ev(`(()=>{const t=document.body.innerText;return {alert:!!document.querySelector('[role="alert"]'), metrics:document.querySelectorAll('.metric').length};})()`);
assert(error.alert && error.metrics === 0, JSON.stringify(error));
results.error = error;
await c('Network.setBlockedURLs', { urls: [] });
await c('Page.reload', { ignoreCache: true });
for (let i = 0; i < 40; i++) { await wait(150); if (await ev(`document.querySelectorAll('.metric').length`) >= 3) break; }
assert(await ev(`document.querySelectorAll('.metric').length`) >= 3, 'recovery after the blocked request did not happen');

// 4. stale (loaded, then the API stops answering for longer than the stale window)
await c('Page.navigate', { url: `${base}/#alerts` });
let loadedRows = 0;
for (let i = 0; i < 60 && loadedRows === 0; i++) { await wait(150); loadedRows = await ev(`document.querySelectorAll('table.data-table tbody tr').length`); }
assert(loadedRows >= 1, 'alerts rows missing before the stale test');
await c('Network.setBlockedURLs', { urls: ['*api*'] });
await wait(68000);
const stale = await ev(`(()=>{const t=document.body.innerText;return {banner:t.includes('STALE'), status:!!document.querySelector('.stalebar[role="status"]'), rowsStillShown:document.querySelectorAll('table.data-table tbody tr').length};})()`);
assert(stale.banner && stale.status && stale.rowsStillShown >= 1, JSON.stringify(stale));
results.stale = stale;
await c('Network.setBlockedURLs', { urls: [] });

// 5. empty projection (separate frontend + API)
if (emptyBase) {
  await c('Page.navigate', { url: `${emptyBase}/#overview` }); await wait(2200);
  const empty = await ev(`(()=>{const t=document.body.innerText;return {copy:t.includes('No windows recorded'), rangesDisabled:Array.from(document.querySelectorAll('.seg button')).every(b=>b.disabled), zeroEvents:t.includes('0'), chartBars:document.querySelectorAll('rect.bar').length};})()`);
  assert(empty.copy && empty.rangesDisabled && empty.zeroEvents && empty.chartBars === 0, JSON.stringify(empty));
  results.empty = empty;
}

console.log(JSON.stringify({ base, emptyBase, results }, null, 1));
ws.close();
