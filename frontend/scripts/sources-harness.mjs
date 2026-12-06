/**
 * Browser harness: drives the Data Sources workspace against the reference
 * ingestion-control server (sources_contract_server.py) through the Vite proxy.
 * Asserts the rendered state equals the server's state at every step and that a
 * double click issues one request.
 *
 * Run with: LIVELENS_FRONTEND_PORT=... SOURCES_API_PORT=... node scripts/sources-harness.mjs
 */
import assert from 'node:assert/strict';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5197'}`;
const apiBase = `http://127.0.0.1:${process.env.SOURCES_API_PORT || '8031'}`;
const tabs = await (await fetch('http://localhost:9227/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const network = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Network.requestWillBeSent') network.push(m.params.request.url); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const api = async (path, init) => { const res = await fetch(`${apiBase}${path}`, { ...init, headers: { 'Content-Type': 'application/json' } }); const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : {} }; };
const serverSource = async sourceId => (await api('/sources')).body.sources.find(s => s.id === sourceId) ?? null;
const hasHooks = (await fetch(`${apiBase}/_requests`).then(r => r.ok).catch(() => false));
async function reset() {
  if (hasHooks) { await api('/_reset', { method: 'POST' }); return; }
  for (const source of (await api('/sources')).body.sources) {
    await api(`/sources/${source.id}/disconnect`, { method: 'POST' });
    await api(`/sources/${source.id}?purge_data=false`, { method: 'DELETE' });
  }
}

async function until(expression, label, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await ev(expression);
    if (value) return value;
    await wait(120);
  }
  throw new Error(`timed out waiting for ${label}`);
}
const row = sourceId => `document.querySelector('[data-source-id="${sourceId}"]')`;
const click = selector => ev(`(()=>{const el=${selector}; if(!el) throw new Error('missing ${selector.replaceAll("'", "\\'")}'); el.click(); return true;})()`);
const setValue = (selector, value) => ev(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await reset();
await c('Page.navigate', { url: `${ui}/#sources` }); await wait(1800);
for (let i = 0; i < 4; i++) { if (!(await ev(`document.body.innerText.includes('The API did not answer')`))) break; await ev(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Retry'); if(b) b.click(); return !!b;})()`); await wait(700); }

const results = {};
const step = (name, detail) => { results[name] = detail; console.log(`ok ${name}: ${JSON.stringify(detail)}`); };

// 1. Empty state tells the user what to do first.
await until(`!!document.querySelector('[data-testid="sources-empty"]')`, 'empty state');
const emptyText = await ev(`document.querySelector('[data-testid="sources-empty"]').innerText`);
assert.match(emptyText, /No sources configured/);
assert.match(emptyText, /First, add a source/);
assert.match(emptyText, /Nothing is being ingested/);
step('empty-state', { text: emptyText.split('\n')[0] });

// 2. Add a Wikimedia source through the form.
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Add source' || b.textContent.trim()==='Add the first source').click()`);
await until(`!!document.querySelector('[data-testid="add-source"]')`, 'add form');
await setValue('#source-agent', 'LiveLens harness (operator@example.test)');
await ev(`Array.from(document.querySelectorAll('[data-testid="add-source"] button[type="submit"]'))[0].click()`);
await until(`!!document.querySelector('[data-source-id]')`, 'new source row');
const [first] = (await api('/sources')).body.sources;
assert.ok(first, 'server created the source');
let rendered = await ev(`(()=>{const r=${row(first.id)};return r?{state:r.dataset.state,text:r.innerText}:null})()`);
assert.equal(rendered.state, 'inactive');
assert.match(rendered.text, /Inactive/);
step('add', { id: first.id, rendered: rendered.state, server: (await serverSource(first.id)).state });

// 3. Validate shows the real result.
await click(`${row(first.id)}.querySelector('[data-action="validate"]')`);
await until(`!!document.querySelector('[data-testid="validate-result"]')`, 'validate result');
const validText = await ev(`document.querySelector('[data-testid="validate-result"]').innerText`);
assert.match(validText, /Valid/);
assert.match(validText, /reachable/);
step('validate', { text: validText.replaceAll('\n', ' ') });

// 4. Preview shows up to five real records.
await click(`${row(first.id)}.querySelector('[data-action="preview"]')`);
await until(`!!document.querySelector('[data-testid="preview-table"]')`, 'preview table');
const previewRows = await ev(`document.querySelectorAll('[data-testid="preview-table"] tbody tr').length`);
assert.equal(previewRows, 5);
step('preview', { rows: previewRows });

// 5. Start with a double click: rendered state must match the server, one request only.
await ev(`(()=>{const b=${row(first.id)}.querySelector('[data-action="start"]'); b.click(); b.click(); return true;})()`);
await until(`(${row(first.id)}.dataset.state === 'running')`, 'running state', 25000);
assert.equal((await serverSource(first.id)).state, 'running');
const startCalls = network.filter(url => url.includes(`/sources/${first.id}/start`)).length;
assert.equal(startCalls, 1, `double click sent ${startCalls} start requests`);
rendered = await ev(`(()=>{const r=${row(first.id)};return {state:r.dataset.state,text:r.innerText}})()`);
assert.match(rendered.text, /Running/);
assert.match(rendered.text, /confirmed by the API/);
step('start-double-click', { requests: startCalls, rendered: rendered.state, server: (await serverSource(first.id)).state });

// 6. Pause and resume.
await click(`${row(first.id)}.querySelector('[data-action="pause"]')`);
await until(`(${row(first.id)}.dataset.state === 'paused')`, 'paused state');
assert.equal((await serverSource(first.id)).state, 'paused');
await click(`${row(first.id)}.querySelector('[data-action="resume"]')`);
await until(`(${row(first.id)}.dataset.state === 'running')`, 'resumed state', 25000);
assert.equal((await serverSource(first.id)).state, 'running');
step('pause-resume', { rendered: 'running', server: 'running' });

// 7. Disconnect returns the server's state.
await click(`${row(first.id)}.querySelector('[data-action="disconnect"]')`);
await until(`(${row(first.id)}.dataset.state === 'inactive')`, 'disconnected state');
assert.equal((await serverSource(first.id)).state, 'inactive');
step('disconnect', { rendered: 'inactive', server: 'inactive' });

// 8. A failed validation surfaces the server's failure detail.
const broken = (await api('/sources', { method: 'POST', body: JSON.stringify({ kind: 'usgs.earthquake.summary', config: { endpoint: 'https://fail.example/feed', poll_interval_seconds: 60 } }) })).body.source;
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Refresh').click()`);
await until(`!!${row(broken.id)}`, 'broken row');
await click(`${row(broken.id)}.querySelector('[data-action="validate"]')`);
await until(`(()=>{const r=${row(broken.id)}.querySelector('[data-testid="validate-result"]');return r&&/Invalid/.test(r.innerText)})()`, 'failed validation');
const brokenText = await ev(`${row(broken.id)}.querySelector('[data-testid="validate-result"]').innerText`);
assert.match(brokenText, /unreachable|HTTP 503|failed/i);
step('validate-failure', { text: brokenText.replaceAll('\n', ' ') });

// 9. A refusal surfaces as a message with a retry path. The real backend has no auth,
// so a stale source (deleted behind the UI) exercises the same error path.
const forbidden = (await api('/sources', { method: 'POST', body: JSON.stringify({ kind: 'usgs.earthquake.summary', config: { endpoint: 'https://forbidden.example/feed', poll_interval_seconds: 60 } }) })).body.source;
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Refresh').click()`);
await until(`!!${row(forbidden.id)}`, 'forbidden row');
if (hasHooks) {
  await click(`${row(forbidden.id)}.querySelector('[data-action="start"]')`);
  await until(`!!document.querySelector('[data-testid="sources-notice"]')`, 'permission notice');
  const notice = await ev(`document.querySelector('[data-testid="sources-notice"]').innerText`);
  assert.match(notice, /Not permitted/);
  assert.match(notice, /Retry/);
  assert.equal((await serverSource(forbidden.id)).state, 'inactive', 'a refusal must not change the server state');
  step('permission-refusal', { text: notice.replaceAll('\n', ' '), server: (await serverSource(forbidden.id)).state });
} else {
  await api(`/sources/${forbidden.id}?purge_data=false`, { method: 'DELETE' });
  await click(`${row(forbidden.id)}.querySelector('[data-action="start"]')`);
  await until(`!!document.querySelector('[data-testid="sources-notice"]')`, 'refusal notice');
  const notice = await ev(`document.querySelector('[data-testid="sources-notice"]').innerText`);
  assert.match(notice, /not found/i);
  assert.match(notice, /Retry/);
  step('stale-source-refusal', { text: notice.replaceAll('\n', ' '), reason: 'real backend has no auth surface' });
}

// 10. Upload rejects a non-CSV file by type before it is sent.
await ev(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Add source').click()`);
await until(`!!document.querySelector('[data-testid="add-source"]')`, 'add form again');
await ev(`Array.from(document.querySelectorAll('[data-testid="add-source"] .seg button')).find(b=>b.textContent.includes('CSV')).click()`);
await until(`!!document.querySelector('#csv-file')`, 'csv input');
await ev(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['not csv'],'notes.txt',{type:'text/plain'}));const el=document.querySelector('#csv-file');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
await wait(200);
await ev(`Array.from(document.querySelectorAll('[data-testid="add-source"] button[type="submit"]'))[0].click()`);
await until(`!!document.querySelector('[data-testid="add-error"]')`, 'upload type rejection');
const typeError = await ev(`document.querySelector('[data-testid="add-error"]').innerText`);
assert.match(typeError, /Only \.csv/);
step('upload-type-rejection', { text: typeError });

// 11. A real CSV upload creates a source with progress support.
await ev(`(()=>{const dt=new DataTransfer();dt.items.add(new File(['id,title\\n1,one\\n2,two'],'sample.csv',{type:'text/csv'}));const el=document.querySelector('#csv-file');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
await wait(200);
await ev(`Array.from(document.querySelectorAll('[data-testid="add-source"] button[type="submit"]'))[0].click()`);
await until(`!!document.querySelector('[data-source-id][data-adapter="upload.csv"]')`, 'csv source row');
const csvSource = (await api('/sources')).body.sources.find(s => s.kind === 'upload.csv');
assert.ok(csvSource, 'server recorded the CSV source');
assert.equal(csvSource.config_summary.filename, 'sample.csv');
step('csv-upload', { id: csvSource.id, adapter: csvSource.adapter });

// 12. Removal requires confirmation, keeps data by default, and is distinct from deleting data.
await click(`${row(first.id)}.querySelector('[data-action="remove"]')`);
await until(`!!document.querySelector('[data-testid="remove-dialog"]')`, 'remove dialog');
const dialog = await ev(`(()=>{const d=document.querySelector('[data-testid="remove-dialog"]');return {text:d.innerText,checked:d.querySelector('input[type=checkbox]').checked}})()`);
assert.match(dialog.text, /Remove configuration/);
assert.match(dialog.text, /stay in the pipeline/);
assert.match(dialog.text, /off by default/);
assert.equal(dialog.checked, false, 'data deletion must be off by default');
step('removal-dialog', { checked: dialog.checked });
await ev(`Array.from(document.querySelectorAll('[data-testid="remove-dialog"] button')).find(b=>/^Remove configuration$/.test(b.textContent.trim())).click()`);
await until(`!${row(first.id)}`, 'row removed');
assert.equal(await serverSource(first.id), null);
const deleteRequests = network.filter(url => url.includes('/sources/') && url.includes('purge_data=false'));
assert.equal(deleteRequests.length, 1);
step('remove', { deleteRequests: deleteRequests.length, purge: false });

console.log(JSON.stringify({ ok: true, steps: Object.keys(results), results }, null, 1));
ws.close();
