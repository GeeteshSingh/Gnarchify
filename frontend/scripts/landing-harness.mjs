/**
 * Browser harness for the recomposed public landing page, the playground and the workspace
 * IA shell. Runs a real Chrome over CDP against the dev server (no backend required for
 * landing and playground; the workspace shows honest error panels because no API is reachable).
 *
 * Asserts, in order: route identity (exactly one h1 and a data-route attribute); the landing
 * renders with no API reachable; the hero's headline, both CTAs and the interactive pipeline
 * are measured inside the first 1440x900 viewport; the single degrade control flips the Clean
 * stage and propagates it; both CTAs navigate; all six workspace deep links still resolve;
 * zero horizontal overflow at 390; axe 0 violations plus painted-surface contrast 0 failures in
 * both themes; and the light/dark, 1440/390, landing/playground captures are never byte-identical.
 * Writes screenshots to SCREENSHOT_DIR.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';

const revision = (() => {
  try { return execSync('git rev-parse --short HEAD', { cwd: new URL('..', import.meta.url).pathname }).toString().trim() || 'dev'; }
  catch { return 'dev'; }
})();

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
const shotBuffer = async () => { const { data } = await c('Page.captureScreenshot', { format: 'png' }); return Buffer.from(data, 'base64'); };
const shot = async name => { const buf = await shotBuffer(); await writeFile(`${out}/${name}.png`, buf); return createHash('sha256').update(buf).digest('hex'); };
const rectOf = selector => ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()`);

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
const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const insideViewport = (rect, width, height) => rect && rect.top >= -0.5 && rect.left >= -0.5 && rect.bottom <= height + 0.5 && rect.right <= width + 0.5;

await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');

// 0. Route identity at 1440x900: exactly one h1, the landing data-route, and a real visual.
await setViewport(1440, 900);
await c('Page.navigate', { url: `${base}/` }); await wait(1200);
const identity = await ev(`({
  route: document.querySelector('main[data-route="landing"]')?.getAttribute('data-route') ?? null,
  h1Count: document.querySelectorAll('h1').length,
  h1: document.querySelector('h1')?.textContent,
  demo: !!document.querySelector('[data-demo-root]'),
  degradedFlag: !!document.querySelector('[data-degraded-flag]')
})`);
assert.equal(identity.route, 'landing', 'landing exposes data-route="landing"');
assert.equal(identity.h1Count, 1, 'the landing has exactly one h1');
assert.equal(identity.h1, 'See the whole journey of live data.');
assert.equal(identity.demo, true, 'the pipeline demonstration root is present');

// 1. Landing renders with no API reachable and the expected architecture copy.
requests = [];
await c('Page.navigate', { url: `${base}/` }); await wait(1200);
const landing = await ev(`(() => {
  const stages = Array.from(document.querySelectorAll('[data-demo-root] .stage')).map(s => s.querySelector('.stage-name').textContent);
  const techs = Array.from(document.querySelectorAll('[data-demo-root] .stage')).map(s => s.querySelector('.stage-tech').textContent);
  const ctas = Array.from(document.querySelectorAll('.hero-actions .button')).map(a => a.textContent.trim());
  return { h1: document.querySelector('h1')?.textContent, stages, techs, ctas,
    mode: document.querySelector('.mode')?.getAttribute('data-mode'),
    modeDisclosure: !!document.querySelector('.hero-mode .mode[data-mode="simulation"]'),
    cornerBadges: Array.from(document.querySelectorAll('[data-demo-root] .tag.example')).filter(el => /SIMULATION/i.test(el.textContent)).length,
    overflow: document.documentElement.scrollWidth > innerWidth + 1 };
})()`);
assert.deepEqual(landing.stages, ['Collect', 'Store', 'Clean', 'Analyse', 'Deliver']);
assert.deepEqual(landing.techs, ['Source adapters', 'Kafka and Bronze', 'Silver', 'Gold', 'API and dashboard']);
assert.ok(landing.ctas.some(t => /playground/i.test(t)) && landing.ctas.some(t => /workspace/i.test(t)), 'both CTAs present');
assert.equal(landing.mode, 'simulation');
assert.equal(landing.modeDisclosure, true, 'one SIMULATION disclosure sits in the hero, before interaction');
assert.equal(landing.cornerBadges, 0, 'no duplicate SIMULATION corner badge on the demonstration panel');
assert.equal(landing.overflow, false);
const apiOnLanding = requests.filter(u => u.includes('/api/'));
assert.deepEqual(apiOnLanding, [], `landing must make no API calls, saw ${apiOnLanding}`);

// 2. Composition: headline, both CTAs and the pipeline are inside the first 1440x900 viewport.
const composition = {
  h1: await rectOf('h1'),
  primaryCta: await rectOf('.hero-actions .button.primary'),
  secondaryCta: await rectOf('.hero-actions .button:not(.primary)'),
  pipeline: await rectOf('[data-demo-root]'),
  stages: await rectOf('[data-demo-root] .stages'),
};
for (const [name, rect] of Object.entries(composition)) {
  assert.ok(rect, `${name} resolves to a box`);
  assert.ok(insideViewport(rect, 1440, 900), `${name} must be inside the first 1440x900 viewport: ${JSON.stringify(rect)}`);
}

// 2a. Build revision id: the served page exposes a build id matching the revision it was built from.
const build = await ev(`({
  meta: document.querySelector('meta[name="livelens-build"]')?.getAttribute('content') ?? null,
  line: document.querySelector('[data-testid="build-id"]')?.textContent?.trim() ?? null
})`);
assert.equal(build.meta, revision, `served meta livelens-build "${build.meta}" must match git revision "${revision}"`);
assert.ok(build.line && build.line.includes(revision), `footer build line "${build.line}" must name revision "${revision}"`);

// 2b. Landing copy names all three modes: simulated walkthrough, recorded real run, connected ingestion.
const modes = await ev(`(() => { const t = document.body.innerText.toLowerCase(); return {
  simulated: /simulated walkthrough/.test(t) && /architecture checker/.test(t),
  recorded: /recorded run/.test(t) && /2026-12-06/.test(t) && /not live/.test(t),
  connected: /connected ingestion/.test(t) && /runs locally/.test(t)
}; })()`);
assert.equal(modes.simulated, true, 'landing must call the playground/checker a simulated walkthrough');
assert.equal(modes.recorded, true, 'landing must name the recorded run, its date and that it is not live');
assert.equal(modes.connected, true, 'landing must say connected ingestion is local-workspace only, not the public site');

// 2c. Every workspace entry point states the local-runtime requirement before the click.
const entry = await ev(`(() => {
  const wsCta = Array.from(document.querySelectorAll('.hero-actions .button')).find(a => /workspace/i.test(a.textContent));
  const reqNote = document.querySelector('[data-testid="workspace-requirement"]');
  const headerLink = Array.from(document.querySelectorAll('.public-nav a')).find(a => /workspace/i.test(a.textContent));
  return {
    ctaHasNote: !!wsCta && !!reqNote && /local runtime/i.test(reqNote.textContent),
    headerQualified: !!headerLink && /local runtime/i.test(headerLink.textContent)
  };
})()`);
assert.equal(entry.ctaHasNote, true, 'the landing workspace CTA needs an adjacent local-runtime note');
assert.equal(entry.headerQualified, true, 'the header workspace link must carry the local-runtime requirement inline');

// 3. The single degrade control visibly degrades one stage and propagates it.
const cleanBefore = await ev(`document.querySelector('[data-stage="clean"]').getAttribute('data-stage-state')`);
assert.notEqual(cleanBefore, 'degraded', 'Clean starts healthy');
await ev(`document.querySelector('[data-control="degrade"]').click()`); await wait(150);
const degraded = await ev(`({
  pressed: document.querySelector('[data-control="degrade"]').getAttribute('aria-pressed'),
  clean: document.querySelector('[data-stage="clean"]').getAttribute('data-stage-state'),
  flag: !!document.querySelector('[data-degraded-flag]'),
  note: document.querySelector('[data-demo-note]')?.getAttribute('data-demo-note'),
  others: Array.from(document.querySelectorAll('[data-demo-root] .stage')).filter(s => s.dataset.stageState === 'degraded').map(s => s.dataset.stage)
})`);
assert.equal(degraded.pressed, 'true');
assert.equal(degraded.clean, 'degraded');
assert.equal(degraded.flag, true);
assert.equal(degraded.note, 'degraded');
assert.deepEqual(degraded.others, ['clean'], 'exactly one stage degrades, never all-red');
await ev(`document.querySelector('[data-control="degrade"]').click()`); await wait(150);
assert.notEqual(await ev(`document.querySelector('[data-stage="clean"]').getAttribute('data-stage-state')`), 'degraded', 'Restore Clean recovers it');

// 4. Primary CTA -> playground.
await ev(`Array.from(document.querySelectorAll('.hero-actions .button')).find(a => /playground/i.test(a.textContent)).click()`); await wait(600);
const playground = await ev(`({ hash: location.hash, h1: document.querySelector('h1')?.textContent, stages: document.querySelectorAll('.pg-stage').length, mode: document.querySelector('.mode')?.getAttribute('data-mode'), route: document.querySelector('main[data-route="playground"]')?.getAttribute('data-route') })`);
assert.equal(playground.hash, '#playground');
assert.match(playground.h1, /playground/i);
assert.equal(playground.stages, 5);
assert.equal(playground.mode, 'simulation');
assert.equal(playground.route, 'playground');
const playback = await ev(`({ scenarios: document.querySelectorAll('#scenario-select option').length, step: !!document.querySelector('[data-control="step"]'), reset: !!document.querySelector('[data-control="reset"]'), status: document.querySelector('[data-playback-status]')?.textContent })`);
assert.equal(playback.scenarios, 4);
assert.ok(playback.step && playback.reset);
assert.match(playback.status, /Step 1 of/);
await ev(`document.querySelector('[data-control="step"]').click()`); await wait(200);
assert.match(await ev(`document.querySelector('[data-playback-status]').textContent`), /Step 2 of/);

// 4b. The public header DOM node survives a landing -> playground -> landing SPA switch.
await c('Page.navigate', { url: `${base}/` }); await wait(900);
await ev(`(() => { window.__bar = document.querySelector('.public-bar'); return true; })()`);
await ev(`document.querySelector('.public-nav a[href="#playground"]').click()`); await wait(600);
assert.equal(await ev(`document.querySelector('.public-bar') === window.__bar`), true, 'public header node is preserved landing -> playground');
await ev(`document.querySelector('.brand-link').click()`); await wait(600);
assert.equal(await ev(`document.querySelector('.public-bar') === window.__bar`), true, 'public header node is preserved playground -> landing');

// 5. Secondary CTA -> workspace Overview (GNAR-51: the entry opens the Overview view, not Activity).
await c('Page.navigate', { url: `${base}/` }); await wait(900);
await ev(`Array.from(document.querySelectorAll('.hero-actions .button')).find(a => /workspace/i.test(a.textContent)).click()`); await wait(900);
assert.equal(await ev('location.hash'), '#home');
assert.equal(await ev('document.querySelector("main h1")?.textContent'), 'Overview');
assert.equal(await ev('document.querySelectorAll(".rail .nav").length >= 6'), true, 'six workspace nav entries present');

// 6. All six workspace deep links still resolve.
const expected = { overview: 'Activity and analytics', pipeline: 'Data journey', explore: 'Explore data', sources: 'Sources', alerts: 'Alerts', replay: 'Recorded Run' };
for (const [hash, title] of Object.entries(expected)) {
  await ev(`(location.hash = ${JSON.stringify(hash)}, true)`); await wait(700);
  assert.equal(await ev('document.querySelector("main h1")?.textContent'), title, `${hash} h1`);
  if (hash === 'replay') assert.match(await ev('document.querySelector(".replaybar")?.textContent || ""'), /NOT LIVE/, 'replay keeps its NOT LIVE banner');
}

// 7. Overflow at 390 on landing, playground and workspace.
await setViewport(390, 844);
for (const [route, ready] of [['', /journey/i], ['#playground', /playground/i], ['#overview', /Activity and analytics/]]) {
  await c('Page.navigate', { url: `${base}/${route}` }); await wait(900);
  assert.match(await ev('document.querySelector("h1")?.textContent || ""'), ready, `390 ${route} h1`);
  assert.equal(await ev('document.documentElement.scrollWidth > innerWidth + 1'), false, `390 ${route} horizontal overflow`);
}

// 8. axe + painted contrast, both themes, landing and workspace.
await setViewport(1440, 900);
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

// 9. Evidence captures: landing + playground, light/dark, 1440 and 390. Every capture must be
// byte-distinct — a blank or stale render would produce identical bytes and fail here.
const hashes = {};
for (const [vp, width, height] of [['1440', 1440, 900], ['390', 390, 844]]) {
  await setViewport(width, height);
  for (const theme of ['light', 'dark']) {
    for (const [route, name] of [['', 'landing'], ['#playground', 'playground']]) {
      await c('Page.navigate', { url: `${base}/${route}` }); await wait(900); await setTheme(theme); await wait(150);
      hashes[`${name}-${theme}-${vp}`] = await shot(`${name}-${theme}-${vp}`);
    }
  }
}
const uniqueHashes = new Set(Object.values(hashes));
assert.equal(uniqueHashes.size, Object.keys(hashes).length, `captures must not be byte-identical: ${JSON.stringify(hashes)}`);

console.log(JSON.stringify({ base, identity, composition, landing, playground, deepLinks: Object.keys(expected), a11y, hashes }, null, 1));
ws.close();
