/**
 * GNAR-19 visual invariants against a running app (CDP, no new dependency).
 * Asserts: the rail fills the shell, route changes reset scroll (including history),
 * no chart text overlaps, connector contrast and endpoint attachment on a consistent
 * grid, and that wide desktop charts are shorter without leaving their viewBox.
 */
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '8540'}`;
const devtools = process.env.CHROME_DEVTOOLS || '9337';
const tabs = await (await fetch(`http://localhost:${devtools}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => { const r = await c('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const HEADINGS = { overview: 'Activity overview', pipeline: 'Pipeline health', sources: 'Source inspector', alerts: 'Alerts' };

async function goto(route, theme) {
  await ev(`localStorage.setItem('livelens.theme', ${JSON.stringify(theme)})`);
  await c('Page.navigate', { url: `${base}/?t=${Date.now()}#${route}` });
  const start = Date.now();
  while (Date.now() - start < 30000) {
    const ready = await ev(`document.querySelector('h1')?.textContent === ${JSON.stringify(HEADINGS[route])} && !document.body.innerText.includes('Loading') && document.querySelectorAll('.panel').length > 0 && document.documentElement.dataset.theme === ${JSON.stringify(theme)}`);
    if (ready) break;
    await wait(250);
  }
  await wait(400);
}

const SHELL = `(() => {
  const rail = document.querySelector('.rail').getBoundingClientRect();
  return { top: Math.round(rail.top), bottom: Math.round(rail.bottom), left: Math.round(rail.left), right: Math.round(rail.right), width: Math.round(rail.width), height: Math.round(rail.height), innerWidth, innerHeight, scrollY };
})()`;

const TEXTS = `(() => {
  const out = [];
  for (const svg of document.querySelectorAll('svg.chart')) {
    const texts = Array.from(svg.querySelectorAll('text')).map(t => { const r = t.getBoundingClientRect(); return { text: t.textContent, cls: t.getAttribute('class') || '', left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
    const collisions = [];
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) collisions.push([a.text, b.text]);
    }
    out.push({ threshold: texts.some(t => t.cls.includes('threshold-label')), texts: texts.length, collisions, viewBoxH: Number((svg.getAttribute('viewBox') || '').split(' ')[3]), displayH: Math.round(svg.getBoundingClientRect().height), scroll: (() => { const w = svg.closest('.chart-scroll'); return w ? { clientWidth: w.clientWidth, scrollWidth: w.scrollWidth } : null; })() });
  }
  return out;
})()`;

const EDGES = `(() => {
  const lum = hex => { const v = hex.replace('#','').match(/../g).map(h => parseInt(h,16)/255).map(x => x <= 0.03928 ? x/12.92 : Math.pow((x+0.055)/1.055,2.4)); return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]; };
  const parse = c => { const m = c.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/); return m ? '#' + [1,2,3].map(i => Number(m[i]).toString(16).padStart(2,'0')).join('') : null; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p,q) => q-p); return (x + 0.05) / (y + 0.05); };
  const panel = parse(getComputedStyle(document.querySelector('.panel')).backgroundColor);
  const nodes = Array.from(document.querySelectorAll('g.node')).map(g => { const m = (g.getAttribute('transform')||'').match(/translate\\(([-\\d.]+),\\s*([-\\d.]+)\\)/); const r = g.querySelector('rect.node-box'); const w = +r.getAttribute('width'), h = +r.getAttribute('height'); return { x: +m[1] + w/2, y: +m[2] + h/2, w, h }; });
  const onBorder = (x, y) => nodes.some(n => { const l = n.x - n.w/2, r = n.x + n.w/2, t = n.y - n.h/2, b = n.y + n.h/2; const nearE = Math.abs(x - l) < 1.01 || Math.abs(x - r) < 1.01; const nearT = Math.abs(y - t) < 1.01 || Math.abs(y - b) < 1.01; const inX = x >= l - 1.01 && x <= r + 1.01, inY = y >= t - 1.01 && y <= b + 1.01; return (nearE && inY) || (nearT && inX); });
  const edges = Array.from(document.querySelectorAll('line.edge')).map(line => {
    const cls = line.getAttribute('class'); const stroke = parse(getComputedStyle(line).stroke);
    return { kind: cls.includes('data') ? 'data' : 'control', stroke, contrast: panel && stroke ? +contrast(stroke, panel).toFixed(2) : null,
      attach: [ [ +line.getAttribute('x1'), +line.getAttribute('y1') ], [ +line.getAttribute('x2'), +line.getAttribute('y2') ] ].map(([x,y]) => onBorder(x,y)),
      x1:+line.getAttribute('x1'), y1:+line.getAttribute('y1'), x2:+line.getAttribute('x2'), y2:+line.getAttribute('y2') };
  });
  const xs = [...new Set(nodes.map(n => Math.round(n.x * 2) / 2))].sort((a,b) => a-b);
  const ys = [...new Set(nodes.map(n => Math.round(n.y * 2) / 2))].sort((a,b) => a-b);
  const gaps = arr => arr.slice(1).map((v,i) => Math.round((v - arr[i]) * 10) / 10);
  return { panel, nodes: nodes.length, edges, x: xs, y: ys, xGaps: gaps(xs), yGaps: gaps(ys) };
})()`;

const report = { shell: [], text: [], edges: [], scroll: [], heights: [] };
await c('Page.navigate', { url: `${base}/` });
await wait(1500);

for (const [width, height] of [[1440, 900], [390, 844]]) {
  const theme = 'light';
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  await goto('overview', theme);
  const shellOverview = await ev(SHELL);
  report.shell.push({ viewport: `${width}x${height}`, route: 'overview', ...shellOverview });
  if (width >= 1024) {
    assert.ok(shellOverview.top <= 64.5, `rail starts at ${shellOverview.top}`);
    assert.ok(shellOverview.bottom >= height - 1, `rail bottom ${shellOverview.bottom} leaves a strip below in ${width}x${height}`);
    assert.ok(shellOverview.width >= 215, `rail width ${shellOverview.width}`);
  } else {
    assert.ok(shellOverview.width >= width - 1, `mobile rail width ${shellOverview.width}`);
  }
  const overviewCharts = await ev(TEXTS);
  report.heights.push({ viewport: `${width}x${height}`, route: 'overview', charts: overviewCharts.map(c => ({ viewBoxH: c.viewBoxH, displayH: c.displayH })) });
  for (const chart of overviewCharts) {
    assert.equal(chart.collisions.length, 0, `${width}x${height} overview text collision ${JSON.stringify(chart.collisions)}`);
    if (width >= 1280) assert.ok(chart.viewBoxH <= 170, `overview chart viewBox height ${chart.viewBoxH} not reduced at >=1280`);
    else assert.ok(chart.viewBoxH === 220, `overview chart viewBox height ${chart.viewBoxH} changed off desktop`);
  }

  // Tall content: scrolling must not expose a strip beside/below the rail.
  await ev('window.scrollTo(0, 1200)');
  await wait(200);
  const shellScrolled = await ev(SHELL);
  if (width >= 1024) assert.ok(shellScrolled.bottom >= height - 1, `rail bottom ${shellScrolled.bottom} after scroll in ${width}x${height}`);

  // Scroll reset on nav click, then back/forward.
  const sequence = [];
  for (const route of ['pipeline', 'sources', 'alerts', 'overview', 'alerts']) {
    await ev('window.scrollTo(0, 1200)');
    await ev(`Array.from(document.querySelectorAll('.nav')).find(b => b.textContent.trim() === ${JSON.stringify({ pipeline: 'Pipeline Health', sources: 'Source Inspector', alerts: 'Alerts', overview: 'Overview' }[route])}).click()`);
    await wait(450);
    sequence.push({ route, scrollY: await ev('scrollY'), scrollTop: await ev('document.documentElement.scrollTop') });
  }
  for (const step of sequence) { assert.equal(step.scrollY, 0, `${width}x${height} ${step.route} after nav click scrollY ${step.scrollY}`); assert.equal(step.scrollTop, 0, `${width}x${height} ${step.route} scrollTop ${step.scrollTop}`); }
  await ev('window.scrollTo(0, 1200)');
  await ev('history.back()'); await wait(450);
  const back = { route: await ev("location.hash"), scrollY: await ev('scrollY') };
  await ev('history.forward()'); await wait(450);
  const forward = { route: await ev("location.hash"), scrollY: await ev('scrollY') };
  assert.equal(back.scrollY, 0, `${width}x${height} history.back scrollY ${back.scrollY}`);
  assert.equal(forward.scrollY, 0, `${width}x${height} history.forward scrollY ${forward.scrollY}`);
  report.scroll.push({ viewport: `${width}x${height}`, sequence, back, forward });

  // Alerts chart labels and height.
  await goto('alerts', theme);
  const alertsCharts = await ev(TEXTS);
  report.text.push({ viewport: `${width}x${height}`, theme, charts: alertsCharts });
  for (const chart of alertsCharts) {
    assert.equal(chart.collisions.length, 0, `${width}x${height} alerts text collision ${JSON.stringify(chart.collisions)}`);
    if (width >= 1280) assert.ok(chart.viewBoxH <= 160, `alerts chart viewBox height ${chart.viewBoxH} not reduced at >=1280`);
  }
  if (width >= 1280) {
    const points = await ev("document.querySelectorAll('svg.chart rect.bar').length");
    if (points > 0) assert.equal(alertsCharts.some(c => c.threshold), true, 'threshold label not rendered with scored windows');
  }
}

// Pipeline connector + grid checks in both themes.
for (const theme of ['light', 'dark']) {
  await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await goto('pipeline', theme);
  const start = Date.now();
  while (Date.now() - start < 20000 && (await ev("document.querySelectorAll('g.node').length")) < 5) await wait(250);
  const facts = await ev(EDGES);
  report.edges.push({ theme, ...facts });
  assert.ok(facts.edges.length > 4, 'expected connector edges');
  for (const kind of ['data', 'control']) {
    const rows = facts.edges.filter(e => e.kind === kind);
    assert.ok(rows.length > 0, `no ${kind} edges`);
    for (const row of rows) {
      assert.ok(row.contrast !== null && row.contrast >= 3, `${theme} ${kind} edge contrast ${row.contrast} below 3:1 (stroke ${row.stroke})`);
      assert.deepEqual(row.attach, [true, true], `${theme} ${kind} endpoint does not land on a node border: ${JSON.stringify(row)}`);
    }
  }
  for (const gap of facts.xGaps) assert.ok(Math.abs(gap - 204) < 0.5, `column gap ${gap} off the 204px grid`);
  for (const gap of facts.yGaps) assert.ok(Math.abs(gap - 94) < 0.5, `row gap ${gap} off the 94px grid`);
  const names = await ev("Array.from(document.querySelectorAll('text.node-name')).map(t => t.textContent)");
  assert.ok(names.some(n => n === 'Schema registry') || !names.includes('schema_registry'), 'component label not humanised');
}

console.log(JSON.stringify(report, null, 2));
ws.close();
