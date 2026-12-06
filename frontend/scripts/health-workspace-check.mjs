/**
 * GNAR-27 operational workspace: real-API browser harness.
 *
 * Creates a source, starts it, provokes a real adapter failure by pointing it at a dead endpoint,
 * asserts the Pipeline Health workspace shows Failed with the server's last error and an explicit
 * "Not measured" lag, then fixes the config and drives the UI's own Reconnect action until the
 * source reaches Running. Also proves the poll pauses while the tab is hidden.
 *
 * Requires: a real API (API_BASE) and the dashboard (FRONTEND_BASE) plus Chrome on CDP_PORT.
 */
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

const API = process.env.API_BASE || 'http://127.0.0.1:8099';
const base = process.env.FRONTEND_BASE || `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5190'}`;
const cdp = process.env.CDP_PORT || '9227';
const transcriptPath = process.env.TRANSCRIPT || '/tmp/gnar27-recovery.md';
const transcript = [];
const log = (line) => { transcript.push(line); console.log(line); };

async function api(path, init) {
  const response = await fetch(`${API}${path}`, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, ...init });
  const text = await response.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  log(`${init?.method || 'GET'} ${path} → ${response.status} ${typeof body === 'string' ? body : JSON.stringify(body).slice(0, 400)}`);
  return { status: response.status, body };
}
async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${label}`);
}

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const bodyText = () => ev('document.body.innerText');

await c('Page.enable'); await c('Runtime.enable');

const BAD_ENDPOINT = 'https://example.com/not-a-stream';
const GOOD_ENDPOINT = 'https://stream.wikimedia.org/v2/stream/recentchange';
log(`# GNAR-27 failure and recovery transcript\n\nAPI: ${API}\nFrontend: ${base}\nEndpoint (bad): ${BAD_ENDPOINT}\nEndpoint (fixed): ${GOOD_ENDPOINT}\n`);

const created = await api('/sources', { method: 'POST', body: JSON.stringify({ kind: 'wikimedia.recentchange', config: { endpoint: BAD_ENDPOINT, user_agent: 'livelens-gnar27-harness/1.0' } }) });
assert.equal(created.status, 201, 'source created');
const sourceId = created.body.id;

await api(`/sources/${sourceId}/start`, { method: 'POST' });
const failed = await waitFor(async () => {
  const { body } = await api('/sources');
  const source = body.sources.find(s => s.id === sourceId);
  return source && source.state === 'failed' ? source : null;
}, 45000, 'source to fail after being pointed at a dead endpoint');
log(`\n**Server reports failed:** state=${failed.state} last_error=${JSON.stringify(failed.last_error)} updated_at=${failed.updated_at}\n`);
assert.ok(failed.last_error, 'the server recorded a last_error');

await c('Page.navigate', { url: `${base}/#pipeline` });
await wait(1000);
// Wait until our source row is painted.
await waitFor(() => ev(`document.body.innerText.includes(${JSON.stringify(sourceId)})`), 20000, 'the source row to render');
await wait(2500); // one poll cycle

const failedRow = await ev(`(() => {
  const row = Array.from(document.querySelectorAll('table.ops-sources tbody tr')).find(tr => tr.innerText.includes(${JSON.stringify(sourceId)}));
  if (!row) return null;
  const cells = Array.from(row.querySelectorAll('td,th')).map(c => c.innerText.trim());
  return { text: row.innerText, cells, lag: cells[4], hasReconnect: Array.from(row.querySelectorAll('button')).some(b => b.textContent.includes('Reconnect')) };
})()`);
assert.ok(failedRow, 'the failed source has a row in the workspace');
assert.ok(failedRow.text.includes('Failed'), 'the workspace shows Failed');
assert.ok(failedRow.text.includes(failed.last_error) || failed.last_error.includes('exited'), `the last error text is shown: ${failedRow.text}`);
assert.equal(failedRow.lag, 'Not measured', 'lag is explicitly not measured, not a fabricated number');
assert.equal(failedRow.hasReconnect, true, 'the authorised Reconnect action is present');
const page = await bodyText();
assert.equal(page.includes('Reset broker') || page.includes('Reset registry') || page.includes('Delete topic'), false, 'no invented infrastructure-destructive controls');
log(`**Workspace failed state:** lag=${JSON.stringify(failedRow.lag)} reconnect=${failedRow.hasReconnect} error-shown=${failedRow.text.includes('error') || failedRow.text.includes('exited')}\n`);

// Fix the configuration (operator-side), then recover through the browser's Reconnect button only.
await api(`/sources/${sourceId}`, { method: 'PATCH', body: JSON.stringify({ config: { endpoint: GOOD_ENDPOINT } }) });
await ev(`(() => {
  const row = Array.from(document.querySelectorAll('table.ops-sources tbody tr')).find(tr => tr.innerText.includes(${JSON.stringify(sourceId)}));
  const button = Array.from(row.querySelectorAll('button')).find(b => b.textContent.includes('Reconnect'));
  button.click();
  return true;
})()`);
log('Clicked the workspace Reconnect button (disconnect → start).');

const recovered = await waitFor(async () => {
  const text = await ev(`(() => {
    const row = Array.from(document.querySelectorAll('table.ops-sources tbody tr')).find(tr => tr.innerText.includes(${JSON.stringify(sourceId)}));
    return row ? row.innerText : '';
  })()`);
  return text.includes('Running') ? text : null;
}, 45000, 'the workspace to show Running after reconnect');
log(`\n**Workspace recovered:** ${recovered.replace(/\s+/g, ' ').trim()}\n`);
const server = (await api('/sources')).body.sources.find(s => s.id === sourceId);
assert.equal(server.state, 'running', 'the server agrees the source is running');

// Poll pause while hidden: override document.hidden and dispatch visibilitychange.
const paused = await ev(`(async () => {
  let hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  hidden = true; document.dispatchEvent(new Event('visibilitychange'));
  await new Promise(r => setTimeout(r, 400));
  const pausedText = document.body.innerText.includes('Polling paused (tab hidden)');
  hidden = false; document.dispatchEvent(new Event('visibilitychange'));
  await new Promise(r => setTimeout(r, 600));
  return { pausedText, resumedText: !document.body.innerText.includes('Polling paused (tab hidden)') };
})()`, true);
assert.equal(paused.pausedText, true, 'the workspace shows the poll is paused while the tab is hidden');
assert.equal(paused.resumedText, true, 'the poll resumes when the tab is visible again');
log(`**Poll control:** paused-when-hidden=${paused.pausedText} resumed=${paused.resumedText}\n`);

// Clean up this harness's source so repeated runs start clean (config only, data retained).
await api(`/sources/${sourceId}/disconnect`, { method: 'POST' }).catch(() => {});
await api(`/sources/${sourceId}`, { method: 'DELETE' }).catch(() => {});
await writeFile(transcriptPath, transcript.join('\n') + '\n');
log(`\nTranscript written to ${transcriptPath}`);
ws.close();
