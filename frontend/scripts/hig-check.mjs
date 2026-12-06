import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5173'}`;
const out = process.env.SCREENSHOT_DIR || '/tmp';
const tabs = await (await fetch('http://localhost:9227/json')).json(), ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.text); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axe = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
await c('Page.enable'); await c('Runtime.enable');

const VIEWPORTS = [['1440x900', 1440, 900], ['1280x800', 1280, 800], ['768x1024', 768, 1024], ['375x812', 375, 812]];
const ROUTES = ['overview', 'pipeline', 'sources', 'alerts'];
const results = [];

for (const theme of ['light', 'dark']) {
  for (const [name, width, height] of VIEWPORTS) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await c('Page.navigate', { url: `${base}/#overview` });
    await wait(2200);
    await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
    for (const route of ROUTES) {
      await ev(`(location.hash = ${JSON.stringify(route)}, true)`);
      await wait(1100);
      const probe = await ev(`(()=>{const b=getComputedStyle(document.body);const body=document.body.innerText;return {
        errorState: body.includes('did not answer') || body.includes('could not be read'),
        metricCount: document.querySelectorAll('.metric').length,
        inspectorLoaded: body.includes('Workload classification') && !body.includes('Classification unavailable.'),
        rows: document.querySelectorAll('table.data-table tbody tr').length,
        nodeCount: document.querySelectorAll('g.node').length,
        backgroundColor:b.backgroundColor,color:b.color,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        h1: (document.querySelector('h1')||{}).textContent,
        tagCount: document.querySelectorAll('.tag').length,
        gradient: Array.from(document.querySelectorAll('.panel, .topbar, .rail')).some(el=>getComputedStyle(el).backgroundImage !== 'none'),
        shadow: Array.from(document.querySelectorAll('.panel')).some(el=>getComputedStyle(el).boxShadow !== 'none'),
        navActive: (document.querySelector('.nav.active')||{}).textContent,
      };})()`);
      assert.equal(probe.overflow, false, `${theme} ${name} ${route} horizontal overflow`);
      assert.equal(probe.gradient, false, `${theme} ${route} gradient found`);
      assert.equal(probe.errorState, false, `${theme} ${name} ${route}: API error state — refusing to report a matrix without data`);
      if (route === 'overview') assert(probe.metricCount >= 3, `${theme} ${name}: metric tiles missing`);
      if (route === 'pipeline') assert(probe.nodeCount >= 5, `${theme} ${name}: topology nodes missing`);
      if (route === 'alerts') assert(probe.rows >= 1, `${theme} ${name}: no flagged windows table rows — the anomaly table was not exercised`);
      if (route === 'sources') assert(probe.inspectorLoaded, `${theme} ${name}: classification or an explicit unavailable state missing`);
      assert.equal(probe.shadow, false, `${theme} ${route} shadow found`);
      await ev(axe);
      const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id+':'+(v.nodes[0]?.target||'')),incomplete:r.incomplete.map(v=>v.id)}))`, true);
      if (name === '1440x900' || name === '375x812') {
        const shot = await c('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        await writeFile(`${out}/hig-${theme}-${name}-${route}.png`, Buffer.from(shot.data, 'base64'));
      }
      results.push({ theme, viewport: name, route, ...probe, violations: audit.violations, incomplete: audit.incomplete });
    }
  }
}

// Keyboard: focus a graph node and activate it.
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: `${base}/#pipeline` }); await wait(2000);
await ev(`(()=>{const n=document.querySelectorAll('g.node'); if(!n.length) throw new Error('no nodes rendered'); n[3].focus(); return n.length})()`);
const focused = await ev(`document.activeElement.getAttribute('aria-label')`);
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await wait(300);
const selected = await ev(`document.querySelector('g.node.selected').getAttribute('aria-label')`);
assert.equal(focused, selected);

// Reduced motion: no animation or transition survives.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await c('Page.navigate', { url: `${base}/#overview` }); await wait(1200);
const motion = await ev(`Array.from(document.querySelectorAll('*')).some(el=>{const s=getComputedStyle(el);return (s.animationName!=='none'&&s.animationDuration!=='0s')||(s.transitionDuration!=='0s')})`);

console.log(JSON.stringify({ results, keyboard: { focused, selected }, reducedMotionStopsMotion: !motion }, null, 1));
ws.close();
