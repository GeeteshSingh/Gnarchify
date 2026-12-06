import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
const tabs = await (await fetch('http://localhost:9227/json')).json(), ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
await c('Page.enable'); await c('Runtime.enable');

// API unreachable: explicit error state, nothing presented as measured.
await c('Network.enable');
await c('Page.navigate', { url: `${base}/#overview` }); await wait(800);
await c('Network.setBlockedURLs', { urls: ['*api*'] });
await c('Page.reload', { ignoreCache: true }); await wait(2000);
const errorState = await ev(`(()=>{const a=document.querySelector('[role="alert"]');return {alert: !!a && a.textContent.includes('could not read'), metrics: document.querySelectorAll('.metric').length};})()`);
console.log('api error state', JSON.stringify(errorState)); assert(errorState.alert && errorState.metrics === 0);
await c('Network.setBlockedURLs', { urls: [] });

// Empty projection: run this script against a frontend pointed at an API with no recorded windows.
await c('Page.navigate', { url: `${base}/#overview` }); await wait(500);
await c('Page.reload', { ignoreCache: true }); await wait(2200);
const emptyState = await ev(`(()=>{const t=document.body.innerText;return {empty: t.includes('No windows recorded'), rangesDisabled: Array.from(document.querySelectorAll('.seg button')).every(b=>b.disabled), zeroStated: t.includes('Never recorded')};})()`);
console.log('empty projection', JSON.stringify(emptyState)); assert(emptyState.empty && emptyState.rangesDisabled);

// Replay mode: historical banner present, recorded time shown.
await c('Page.navigate', { url: `${base}/#overview` }); await wait(1500);
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Historical replay')).click()`); await wait(1500);
const replay = await ev(`(()=>{const t=document.body.innerText;return {historical: t.includes('HISTORICAL REPLAY') && t.includes('NOT LIVE'), recorded: /recorded\\s+2026-12-06T/.test(t), notLiveClaim: !t.includes('LIVE · operator asserted')};})()`);
console.log('replay mode', JSON.stringify(replay)); assert(replay.historical && replay.recorded);
ws.close();
