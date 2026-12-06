import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
const tabs = await (await fetch('http://localhost:9227/json')).json(), ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const health = {
  status: 'ok', scope: 'projection only', overall_status: 'ok',
  components: {
    projection: { status: 'readable', checked_at: '2026-12-06T03:00:00.000Z' },
    broker: { status: 'reachable', checked_at: '2026-12-06T03:00:00.000Z' },
    source: { status: 'recent_ack', checked_at: '2026-12-06T03:00:00.000Z', rejected_total: 0 },
    consumer: { status: 'progressing', checked_at: '2026-12-06T03:00:00.000Z', consecutive_retriable_errors: 0, heartbeat_age_seconds: 0.4 }
  }
};
const bodies = { '/api/health': health, '/api/metrics/windows': { windows: [] }, '/api/provenance': { mode: 'unspecified', mode_basis: 'operator configured; not verified from records', replay: { status: 'unknown' }, attribution: 'Source: Wikimedia projects, CC BY-SA 4.0' } };
ws.addEventListener('message', event => {
  const m = JSON.parse(event.data);
  if (m.method === 'Fetch.requestPaused') {
    const path = new URL(m.params.request.url).pathname;
    const body = bodies[path];
    if (!body) return void c('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {});
    void c('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(body)).toString('base64') }).catch(() => {});
  }
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const ev = async expression => { const r = await c('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
await c('Page.enable'); await c('Runtime.enable');
await c('Fetch.enable', { patterns: [{ urlPattern: '*://*/api/*', requestStage: 'Request' }] });
await c('Page.navigate', { url: base });
await new Promise(r => setTimeout(r, 2500));
const chips = await ev(`Array.from(document.querySelectorAll('.state')).map(s=>({text:s.textContent.trim(),cls:s.className}))`);
const strict = (text) => chips.some(c => c.text.includes(text) && c.cls.includes('healthy'));
const projectOk = strict('ok');
const broker = strict('reachable'), source = strict('recent ack'), consumer = strict('progressing');
console.log(JSON.stringify({ chips, projectOk, broker, source, consumer }));
assert(projectOk && broker && source && consumer, 'a bare ok probe must render healthy');
await c('Fetch.disable');
ws.close();
