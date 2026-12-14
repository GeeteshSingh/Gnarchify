/**
 * Browser harness for the public landing page, the playground and the workspace IA shell.
 * Runs a real Chrome over CDP against the dev server (no backend required for landing and
 * playground; the workspace shows honest error panels because no API is reachable).
 *
 * Asserts: the landing renders with no API reachable, both CTAs navigate, all six workspace
 * deep links still resolve, zero horizontal overflow at 390, and axe 0 violations plus
 * painted-surface contrast 0 failures in both themes. Writes screenshots to SCREENSHOT_DIR.
 */
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdp = process.env.CHROME_DEVTOOLS || '9511';
const out = process.env.SCREENSHOT_DIR || '/tmp';
const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); let requests = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const shot = async name => { const { data } = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(data, 'base64')); };

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => {
    for (let node = el; node; node = node.parentElement) {
      const bg = parse(getComputedStyle(node).backgroundColor);
      if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const fg = parse(style.color).slice(0, 3);
    const bg = background(el);
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured };
})()`;

const audit = async () => {
  await ev(axeSource);
  return ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
};
const setTheme = theme => ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

// 1. Landing renders with no API reachable.
requests = [];
await c('Page.navigate', { url: `${base}/` }); await wait(1200);
const landing = await ev(`(() => {
  const stages = Array.from(document.querySelectorAll('.stage')).map(s => s.querySelector('.stage-name').textContent);
  const techs = Array.from(document.querySelectorAll('.stage')).map(s => s.querySelector('.stage-tech').textContent);
  const ctas = Array.from(document.querySelectorAll('.hero-actions .button')).map(a => a.textContent.trim());
  return { h1: document.querySelector('h1')?.textContent, stages, techs, ctas,
    mode: document.querySelector('.mode')?.getAttribute('data-mode'),
    overflow: document.documentElement.scrollWidth > innerWidth + 1 };
})()`);
assert.equal(landing.h1, 'See the whole journey of live data.');
assert.deepEqual(landing.stages, ['Collect', 'Store', 'Clean', 'Analyse', 'Deliver']);
assert.deepEqual(landing.techs, ['Source adapters', 'Kafka and Bronze', 'Silver', 'Gold', 'API and dashboard']);
assert.ok(landing.ctas.some(t => /playground/i.test(t)) && landing.ctas.some(t => /workspace/i.test(t)), 'both CTAs present');
assert.equal(landing.mode, 'simulation');
assert.equal(landing.overflow, false);
const apiOnLanding = requests.filter(u => u.includes('/api/'));
assert.deepEqual(apiOnLanding, [], `landing must make no API calls, saw ${apiOnLanding}`);

// 2. Primary CTA -> playground.
await ev(`Array.from(document.querySelectorAll('.hero-actions .button')).find(a => /playground/i.test(a.textContent)).click()`); await wait(600);
const playground = await ev(`({ hash: location.hash, h1: document.querySelector('h1')?.textContent, stages: document.querySelectorAll('.stage').length, mode: document.querySelector('.mode')?.getAttribute('data-mode') })`);
assert.equal(playground.hash, '#playground');
assert.match(playground.h1, /five stages/i);
assert.equal(playground.stages, 5);
assert.equal(playground.mode, 'simulation');
// playback controls and scenario picker are present and interactive
const playback = await ev(`({ scenarios: document.querySelectorAll('#scenario-select option').length, step: !!document.querySelector('[data-control="step"]'), reset: !!document.querySelector('[data-control="reset"]'), status: document.querySelector('[data-playback-status]')?.textContent })`);
assert.equal(playback.scenarios, 4);
assert.ok(playback.step && playback.reset);
assert.match(playback.status, /Step 1 of/);
await ev(`document.querySelector('[data-control="step"]').click()`); await wait(200);
assert.match(await ev(`document.querySelector('[data-playback-status]').textContent`), /Step 2 of/);

// 3. Secondary CTA -> workspace overview.
await c('Page.navigate', { url: `${base}/` }); await wait(900);
await ev(`Array.from(document.querySelectorAll('.hero-actions .button')).find(a => /workspace/i.test(a.textContent)).click()`); await wait(900);
assert.equal(await ev('location.hash'), '#overview');
assert.equal(await ev('document.querySelector("main h1")?.textContent'), 'Activity overview');
assert.equal(await ev('document.querySelectorAll(".rail .nav").length >= 6'), true, 'six workspace nav entries present');

// 4. All six workspace deep links still resolve.
const expected = { overview: 'Activity overview', pipeline: 'Pipeline health', explore: 'Data explorer', sources: 'Source inspector', alerts: 'Alerts', replay: 'Recorded pipeline run' };
for (const [hash, title] of Object.entries(expected)) {
  await ev(`(location.hash = ${JSON.stringify(hash)}, true)`); await wait(700);
  if (hash === 'replay') {
    assert.equal(await ev('document.querySelector("main h1")?.textContent'), title, `${hash} h1`);
    assert.match(await ev('document.querySelector(".replaybar")?.textContent || ""'), /NOT LIVE/, 'replay keeps its NOT LIVE banner');
  } else {
    assert.equal(await ev('document.querySelector("main h1")?.textContent'), title, `${hash} h1`);
  }
}

// 5. Overflow at 390 on landing, playground and workspace.
await c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
for (const [route, ready] of [['', /journey/i], ['#playground', /five stages/i], ['#overview', /Activity overview/]]) {
  await c('Page.navigate', { url: `${base}/${route}` }); await wait(900);
  assert.match(await ev('document.querySelector("h1")?.textContent || ""'), ready, `390 ${route} h1`);
  assert.equal(await ev('document.documentElement.scrollWidth > innerWidth + 1'), false, `390 ${route} horizontal overflow`);
}
assert.equal(await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }).then(() => true), true);

// 6. axe + painted contrast, both themes, landing and workspace.
const a11y = [];
for (const theme of ['light', 'dark']) {
  for (const [route, name] of [['', 'landing'], ['#overview', 'workspace']]) {
    await c('Page.navigate', { url: `${base}/${route}` }); await wait(900);
    await setTheme(theme); await wait(150);
    const contrast = await ev(CONTRAST_PROBE);
    const result = await audit();
    a11y.push({ theme, route: name, contrastFailures: contrast.failures, measured: contrast.measured, axeViolations: result.violations });
    assert.deepEqual(contrast.failures, [], `${theme} ${name} contrast failures`);
    assert.deepEqual(result.violations, [], `${theme} ${name} axe violations`);
  }
}

// 7. Evidence screenshots: landing + workspace, light/dark, 1440 and 390.
for (const [vp, width, height] of [['1440', 1440, 1000], ['390', 390, 844]]) {
  await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
  for (const theme of ['light', 'dark']) {
    for (const [route, name] of [['', 'landing'], ['#playground', 'playground'], ['#overview', 'workspace']]) {
      await c('Page.navigate', { url: `${base}/${route}` }); await wait(800); await setTheme(theme); await wait(150); await shot(`${name}-${theme}-${vp}`);
    }
  }
}

console.log(JSON.stringify({ base, landing, playground, deepLinks: Object.keys(expected), a11y }, null, 1));
ws.close();
