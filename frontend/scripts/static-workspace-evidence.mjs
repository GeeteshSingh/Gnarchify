/**
 * Captures the public static site's workspace behaviour for GNAR-51 (before/after).
 * Opens each route in a fresh browser context, waits for the probes to settle, screenshots
 * at 1440x900 and 390x844, and records the DOM facts the founder asked about: the failing
 * dashboard, measurement-looking values, how the parser failure is surfaced, and where the
 * "Open Engineering Workspace" / "Overview" entry lands.
 *
 * Usage: node scripts/static-workspace-evidence.mjs  (chrome already listening on CDP_PORT)
 *   SITE=https://livelens.pages.dev  OUT=evidence/gnar51-static host label
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const site = process.env.SITE || 'https://livelens.pages.dev';
const out = process.env.OUT || '/tmp/gnar51';
const label = process.env.LABEL || 'before';
const cdpPort = process.env.CDP_PORT || '9361';
await mkdir(out, { recursive: true });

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

async function freshPage(width, height) {
  const { browserContextId } = await c('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await c('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await c('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params = {}) => c(method, params, sessionId);
  await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable');
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  const ev = async (expression, awaitPromise = false) => {
    const r = await s('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed');
    return r.result.value;
  };
  const navigate = async url => {
    await s('Page.navigate', { url });
    await wait(400);
    await ev(`document.readyState`);
    await wait(2600);
  };
  const shot = async name => {
    const png = await s('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${out}/${name}.png`, Buffer.from(png.data, 'base64'));
  };
  return { s, ev, navigate, shot, close: () => c('Target.disposeBrowserContext', { browserContextId }) };
}

const FACTS = `(() => {
  const text = document.body.innerText;
  const num = Array.from(document.querySelectorAll('.metric .num, .priority-num, .num'))
    .map(el => el.textContent.trim()).filter(Boolean).slice(0, 12);
  const errorPanel = document.querySelector('main .panel h2')?.textContent?.trim() ?? null;
  return {
    title: document.title,
    route: document.getElementById('root')?.dataset.route ?? null,
    h1: Array.from(document.querySelectorAll('h1')).map(h => h.textContent.trim()),
    panelHeading: errorPanel,
    showsApiDidNotAnswer: text.includes('The API did not answer'),
    showsLocalSetup: /local live lens runtime|runs locally|local runtime/i.test(text),
    hasOpenRecordedRun: /open recorded run/i.test(text),
    showsRetry: Array.from(document.querySelectorAll('button')).some(b => b.textContent.trim() === 'Retry'),
    numbers: num,
    bodyExcerpt: text.split('\\n').map(s => s.trim()).filter(Boolean).slice(0, 14),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  };
})()`;

const report = { site, label, capturedAt: new Date().toISOString(), items: {} };

// Item 1 + 2 + 3: the workspace route with no runtime behind it.
for (const [name, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
  const p = await freshPage(width, height);
  await p.navigate(`${site}/#home`);
  const facts = await p.ev(FACTS);
  // The real cause behind "The API did not answer": what /api/ingest/state actually returned.
  const probe = await p.ev(`fetch('/api/ingest/state', { headers: { Accept: 'application/json' } })
    .then(async r => ({ status: r.status, type: r.headers.get('content-type'), body: (await r.text()).slice(0, 200) }))
    .catch(e => ({ error: String(e) }))`, true);
  await p.shot(`workspace-${label}-${name}`);
  report.items[`workspace-${name}`] = { ...facts, ingestProbe: probe };
  await p.close();
}

// Item 4: where the workspace entry lands, from the landing page's own link.
{
  const p = await freshPage(1440, 900);
  await p.navigate(`${site}/`);
  const landing = await p.ev(`(() => ({
    linkText: 'Open Engineering Workspace',
    href: Array.from(document.querySelectorAll('a')).find(a => /Open Engineering Workspace/.test(a.textContent))?.getAttribute('href') ?? null,
  }))()`);
  const clicked = await p.ev(`(() => { const a = Array.from(document.querySelectorAll('a')).find(a => /Open Engineering Workspace/.test(a.textContent)); if (!a) return false; a.click(); return true; })()`);
  await wait(2600);
  const facts = await p.ev(FACTS);
  await p.shot(`overview-entry-${label}-1440x900`);
  report.items['overview-entry'] = { ...landing, clicked, ...facts };
  await p.close();
}

await writeFile(`${out}/static-workspace-${label}.json`, JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
ws.close();
