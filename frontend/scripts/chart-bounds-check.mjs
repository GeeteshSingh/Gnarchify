/**
 * Regression checks for chart bounds and topology readability against a running app.
 * Every bar must sit inside the plotting rectangle at three viewports, the tallest
 * value must not exceed the top gridline, node labels must fit their boxes, and the
 * page heading and navigation must be visible at initial load.
 */
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '8530'}`;
const devtools = process.env.CHROME_DEVTOOLS || '9227';
const tabs = await (await fetch(`http://localhost:${devtools}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => { const r = await c('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));

const BARS_INSIDE_PLOT = `(() => {
  const out = [];
  for (const svg of document.querySelectorAll('svg.chart')) {
    const clip = svg.querySelector('clipPath rect');
    if (!clip) { out.push({ ok: false, why: 'no plot clip' }); continue; }
    const px = +clip.getAttribute('x'), py = +clip.getAttribute('y');
    const pw = +clip.getAttribute('width'), ph = +clip.getAttribute('height');
    const bars = Array.from(svg.querySelectorAll('rect.bar'));
    let escaped = 0, tallest = 0;
    for (const b of bars) {
      const x = +b.getAttribute('x'), y = +b.getAttribute('y');
      const w = +b.getAttribute('width'), h = +b.getAttribute('height');
      if (x < px - 0.5 || x + w > px + pw + 0.5 || y < py - 0.5 || y + h > py + ph + 0.5) escaped++;
      tallest = Math.max(tallest, h);
    }
    const topTick = Array.from(svg.querySelectorAll('.axis-text')).map(t => Number(t.textContent.replace(/,/g, ''))).filter(Number.isFinite);
    out.push({ ok: escaped === 0, escaped, bars: bars.length, tallest, plotH: ph, topTick: topTick.length ? Math.max(...topTick) : null });
  }
  return out;
})()`;

const TOPOLOGY = `(() => {
  const nodes = Array.from(document.querySelectorAll('g.node'));
  const boxes = nodes.map(n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
  const labelOverflow = [];
  for (const n of nodes) {
    const box = n.querySelector('rect.node-box').getBoundingClientRect();
    for (const t of n.querySelectorAll('text.node-name')) {
      const r = t.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1) labelOverflow.push(t.textContent);
    }
  }
  let overlap = 0;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++;
  }
  const h1 = document.querySelector('h1').getBoundingClientRect();
  const nav = document.querySelector('.rail').getBoundingClientRect();
  return { count: nodes.length, overlap, labelOverflow, h1Top: Math.round(h1.top), h1Bottom: Math.round(h1.bottom), navTop: Math.round(nav.top), innerHeight };
})()`;

const results = [];
for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  for (const [route, heading] of [['overview', 'Activity overview'], ['pipeline', 'Pipeline health'], ['sources', 'Source inspector'], ['alerts', 'Alerts']]) {
    await c('Page.navigate', { url: `${base}/#${route}` });
    await wait(1200);
    await ev(`(()=>{document.querySelector('h1');return true})()`);
    const start = Date.now();
    while (Date.now() - start < 30000) {
      const ready = await ev(`document.querySelector('h1')?.textContent === ${JSON.stringify(heading)} && !document.body.innerText.includes('Loading') && document.querySelectorAll('.panel').length > 0`);
      if (ready) break;
      await wait(250);
    }
    await wait(500);
    const facts = { viewport: `${width}x${height}`, route };
    if (route === 'overview' || route === 'sources' || route === 'alerts') {
      const charts = await ev(BARS_INSIDE_PLOT);
      facts.charts = charts;
      for (const chart of charts) {
        assert.equal(chart.ok, true, `${width}x${height} ${route}: bars escaped the plot ${JSON.stringify(chart)}`);
        if (chart.topTick !== null) assert.ok(chart.tallest <= chart.plotH + 0.5, `${width}x${height} ${route}: bar taller than plot`);
      }
    }
    if (route === 'pipeline') {
      const topo = await ev(TOPOLOGY);
      facts.topology = topo;
      assert.ok(topo.count >= 5, `${width}x${height}: topology nodes missing`);
      assert.equal(topo.overlap, 0, `${width}x${height}: node boxes overlap`);
      assert.deepEqual(topo.labelOverflow, [], `${width}x${height}: node labels overflow their boxes`);
      assert.ok(topo.h1Top >= 0 && topo.h1Bottom <= topo.innerHeight, `${width}x${height}: page heading not visible at load (top ${topo.h1Top}, bottom ${topo.h1Bottom})`);
      assert.ok(topo.navTop < topo.innerHeight, `${width}x${height}: navigation not visible at load`);
    }
    results.push(facts);
  }
}
console.log(JSON.stringify({ base, results }, null, 2));
ws.close();
