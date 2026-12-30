/**
 * Workspace hierarchy harness (V2 workspace at `#ws`).
 *
 * Proves route identity, the rail hierarchy (Operate then Investigate), first-viewport priority,
 * keyboard order in the rail, and captures each view in both themes at 1440 and 390.
 * The harness fails if two captures share a route/view id or two screenshots are byte-identical.
 *
 * Run against a live stack: frontend/scripts/run-workspace-harness.sh
 * (the script seeds the local API, starts `vite preview` with the /api proxy and Chrome).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5257'}`;
const cdpPort = process.env.CDP_PORT || '9357';
const out = process.env.SCREENSHOT_DIR || '/tmp/hierarchy';
await mkdir(out, { recursive: true });

const tabs = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const CONTRAST = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => { for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3); } return [255, 255, 255]; };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('.fl-page *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text || ['STYLE', 'SCRIPT', 'NOSCRIPT'].includes(el.tagName)) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const l1 = lum(parse(style.color).slice(0, 3)); const l2 = lum(background(el));
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: +ratio.toFixed(2) });
  }
  return { failures, measured };
})()`;

await c('Page.enable'); await c('Runtime.enable');
await c('Page.addScriptToEvaluateOnNewDocument', { source: `try{const t=localStorage.getItem('livelens.theme'); if(t==='light'||t==='dark') document.documentElement.dataset.theme=t;}catch(e){}` });

const VIEWS = ['overview', 'sources', 'explore', 'quarantine', 'alerts', 'runs'];
const seen = new Set(); const hashes = new Map(); const failures = [];
function check(ok, name, detail) {
  if (!ok) { failures.push(name); console.error('FAIL', name, JSON.stringify(detail ?? '').slice(0, 220)); }
  else console.log('ok  ', name);
}
async function open(view, theme, width, height) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${ui}/?_=${Math.random()}` });
  await wait(350);
  await ev(`localStorage.setItem('livelens.theme', ${JSON.stringify(theme)})`);
  await c('Page.navigate', { url: `${ui}/#ws?view=${view}` });
  await wait(2600);
  const png = (await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(await ev('document.documentElement.scrollHeight'), 2400), scale: 1 } })).data;
  await writeFile(`${out}/ws-${view}-${theme}-${width}.png`, Buffer.from(png, 'base64'));
  return png;
}

let shots = 0;
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    for (const view of VIEWS) {
      const png = await open(view, theme, width, width < 500 ? 844 : 900);
      const state = await ev(`({
        route: document.querySelector('main[data-route]')?.dataset.route,
        view: document.querySelector('main[data-route]')?.dataset.view,
        h1: document.querySelectorAll('h1').length,
        h1Text: document.querySelector('h1')?.innerText ?? '',
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        rail: Array.from(document.querySelectorAll('.fl-ws__rail a')).map(a => a.innerText.trim()),
      })`);
      const digest = createHash('sha1').update(png).digest('hex');
      check(state.route === 'ws' && state.view === view && state.h1 === 1 && state.h1Text.length > 3, `identity ${view} ${theme} ${width}`, state);
      check(!seen.has(`${state.view}-${theme}-${width}`), `unique capture id ${view} ${theme} ${width}`);
      seen.add(`${state.view}-${theme}-${width}`);
      check(!hashes.has(digest), `distinct screenshot ${view} ${theme} ${width}`, hashes.get(digest));
      hashes.set(digest, `${view}-${theme}-${width}`);
      check(state.scroll <= state.inner + 1, `no overflow ${view} ${theme} ${width}`, { scroll: state.scroll, inner: state.inner });
      if (theme === 'light' && width === 1440) {
        const axe = await ev(axeSource + `; axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } }).then(r => r.violations.map(v => v.id))`, true);
        check(axe.length === 0, `axe ${view} light 1440`, axe);
        const paint = await ev(CONTRAST);
        check(paint.failures.length === 0, `painted contrast ${view} light 1440`, paint.failures.slice(0, 4));
      }
      if (theme === 'dark' && width === 390) {
        const paint = await ev(CONTRAST);
        check(paint.failures.length === 0, `painted contrast ${view} dark 390`, paint.failures.slice(0, 4));
      }
      shots += 1;
    }
  }
}

// rail hierarchy and keyboard order on the overview
await open('overview', 'light', 1440, 900);
const rail = await ev(`(() => {
  const groups = Array.from(document.querySelectorAll('.fl-ws__rail .fl-ws__railgroup')).map(g => g.innerText.trim());
  const links = Array.from(document.querySelectorAll('.fl-ws__rail a')).map(a => ({ text: a.innerText.trim(), href: a.getAttribute('href') }));
  const focusable = links.map(a => { const el = document.querySelector('.fl-ws__rail a[href="' + a.href + '"]'); el.focus(); return document.activeElement === el; });
  return { groups, links, focusable };
})()`);
check(rail.groups.join('|') === 'OPERATE|INVESTIGATE' || rail.groups.join('|') === 'Operate|Investigate', 'rail groups run Operate then Investigate', rail.groups);
check(rail.links.slice(0, 5).map(l => l.href.split('view=')[1]?.split('&')[0]).join(',').startsWith('overview,sources,explore,quarantine,alerts'), 'operate group order', rail.links.map(l => l.href));
check(rail.focusable.every(Boolean), 'every rail link takes keyboard focus', rail.focusable);
const firstViewport = await ev(`(() => {
  const h1 = document.querySelector('h1').getBoundingClientRect();
  const rail = document.querySelector('.fl-ws__rail').getBoundingClientRect();
  const firstCard = document.querySelector('.fl-ws__kpi')?.getBoundingClientRect();
  return { h1Top: Math.round(h1.top), railTop: Math.round(rail.top), firstCardTop: firstCard ? Math.round(firstCard.top) : null, vh: window.innerHeight };
})()`);
check(firstViewport.h1Top < 240 && firstViewport.railTop < 140 && (firstViewport.firstCardTop ?? 9999) < firstViewport.vh, 'first viewport carries the heading, rail and first reading', firstViewport);
check(errors.length === 0, 'no console errors', errors.slice(0, 3));

console.log(JSON.stringify({ result: failures.length ? 'fail' : 'pass', captures: shots, views: VIEWS.length, failures }, null, 1));
process.exit(failures.length ? 1 : 0);
