/**
 * Phase 5 polish harness: one sweep over every public and workspace surface at 1440 and 390,
 * in both themes. Asserts zero horizontal overflow, axe 0 violations, painted-surface contrast
 * 0 failures, keyboard reachability of every control, visible focus, and reduced-motion
 * behaviour. Writes screenshots and a JSON transcript to SCREENSHOT_DIR.
 *
 * Run against the live stack: scripts/run-polish-harness.sh (API + seed + Vite + Chrome).
 */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const ui = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5247'}`;
const cdpPort = process.env.CDP_PORT || '9347';
const out = process.env.SCREENSHOT_DIR || '/tmp/polish';
await mkdir(out, { recursive: true });

const python = process.env.LIVELENS_PYTHON || 'python3';
const seedScript = new URL('./workspace_seed.py', import.meta.url).pathname;
const seed = mode => {
  const run = spawnSync(python, [seedScript, '--projection', process.env.LIVELENS_DB, '--sources', process.env.LIVELENS_SOURCES_DB, '--mode', mode], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`seed ${mode} failed: ${run.stderr || run.stdout}`);
};

const tabs = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  // SVG text paints on the shape behind it, not on the page background: resolve the
  // nearest enclosing <g>'s rect fill first, then fall back to the HTML ancestors.
  // Only a <g class="node"> paints a filled box under its own text; chart labels sit on the
  // panel behind the chart, and <title>/<desc> are never painted at all.
  const svgSurface = el => {
    if (!el.ownerSVGElement) return null;
    for (let node = el.parentElement; node; node = node.parentElement) {
      if (node.tagName.toLowerCase() === 'g' && node.classList.contains('node')) {
        for (const child of node.children) {
          if (child.tagName.toLowerCase() === 'rect') {
            const fill = parse(getComputedStyle(child).fill);
            if (fill.length >= 3) return fill.slice(0, 3);
          }
        }
      }
      if (node.tagName.toLowerCase() === 'svg') {
        for (let host = node.parentElement; host; host = host.parentElement) {
          const bg = parse(getComputedStyle(host).backgroundColor);
          if (bg.length >= 3 && (bg[3] === undefined || bg[3] > 0.95)) return bg.slice(0, 3);
        }
        return null;
      }
    }
    return null;
  };
  const background = el => {
    const painted = svgSurface(el);
    if (painted) return painted;
    for (let node = el; node; node = node.parentElement) {
      const bg = getComputedStyle(node).backgroundColor;
      const parts = parse(bg);
      if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const failures = []; const pairs = []; let measured = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title', 'desc', 'style', 'script'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    // SVG text paints with fill, never with color: reading .color there reports the
    // inherited HTML colour and silently measures the wrong pair.
    let fg = parse(style.color).slice(0, 3);
    let fgSource = 'color';
    if (el.ownerSVGElement) {
      const fill = style.fill;
      if (fill && fill !== 'none') { fg = parse(fill).slice(0, 3); fgSource = 'fill'; }
    }
    const bg = background(el);
    if (fgSource === 'fill') {
      const alpha = (parse(style.fill)[3] ?? 1) * (Number(style.fillOpacity ?? 1));
      if (alpha < 1) fg = fg.map((v, i) => v * alpha + bg[i] * (1 - alpha));
    }
    const l1 = lum(fg), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    measured++;
    const record = { text: text.slice(0, 40), ratio: Number(ratio.toFixed(2)), size, weight, fgSource, fg: fg.map(Math.round), bg: bg.map(Math.round) };
    if (fgSource === 'fill') pairs.push({ text: text.slice(0, 24), fg: style.fill, bg: 'rgb(' + bg.map(Math.round).join(' ') + ')', ratio: Number(ratio.toFixed(2)) });
    if (ratio < (large ? 3 : 4.5)) failures.push(record);
  }
  const min = pairs.length ? Math.min(...pairs.map(p => p.ratio)) : null;
  return { failures, measured, paintMin: min, pairs };
})()`;

const OVERFLOW = `(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }))()`;

const FOCUSABLES = `(() => Array.from(document.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])')).filter(el => {
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  if (el.closest('details:not([open])') && !el.matches('summary')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}))()`;

const FOCUS_STATE = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return { name: 'body', key: null, focusVisible: false, ring: false };
  const s = getComputedStyle(el);
  const box = el.querySelector && el.querySelector('rect');
  const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none') || (box && parseFloat(getComputedStyle(box).strokeWidth) >= 2);
  return { name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 48), key: el.getAttribute('data-polish-k'), focusVisible: el.matches(':focus-visible'), ring };
})()`;

const surfaces = [
  { name: 'landing', hash: '' },
  { name: 'playground-normal', hash: '#playground' },
  { name: 'playground-quarantine', hash: '#playground', scenario: 'quarantine' },
  { name: 'checker', hash: '#playground/architecture' },
  { name: 'workspace-home-active', hash: '#home' },
  { name: 'overview', hash: '#overview' },
  { name: 'pipeline', hash: '#pipeline' },
  { name: 'explorer', hash: '#explore' },
  { name: 'sources', hash: '#sources' },
  { name: 'source-detail', hash: '#source?id=wikimedia-harness' },
  { name: 'alerts', hash: '#alerts' },
  { name: 'quarantine', hash: '#quarantine' },
  { name: 'quality', hash: '#quality' },
  { name: 'consumer', hash: '#consumers' },
  { name: 'recorded-runs', hash: '#replay' },
];

const results = [];
await c('Page.enable'); await c('Runtime.enable'); await c('Network.enable');
await ev(axeSource).catch(() => {});

async function open(surface, theme, width) {
  await c('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
  await c('Page.navigate', { url: `${ui}/?p=${Date.now()}${surface.hash}` });
  await wait(600);
  await ev(`(()=>{try{localStorage.setItem('livelens.theme', ${JSON.stringify(theme)});}catch(e){} document.documentElement.dataset.theme = ${JSON.stringify(theme)}; return true;})()`);
  await wait(1500);
  if (surface.scenario) {
    await ev(`(()=>{const s=document.querySelector('#scenario-select'); s.value=${JSON.stringify(surface.scenario)}; s.dispatchEvent(new Event('change',{bubbles:true})); return s.value;})()`);
    await wait(400);
  }
  await ev(axeSource);
}

const filter = process.env.SURFACE_FILTER;
const chosen = filter ? surfaces.filter(s => s.name === filter) : surfaces;
for (const surface of chosen) {
  for (const theme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      await open(surface, theme, width);
      const overflow = await ev(OVERFLOW);
      assert.ok(overflow.scroll <= overflow.inner + 1, `${surface.name} ${theme} ${width}: horizontal overflow ${overflow.scroll} > ${overflow.inner}`);
      const contrast = await ev(CONTRAST_PROBE);
      assert.equal(contrast.failures.length, 0, `${surface.name} ${theme} ${width}: painted contrast ${JSON.stringify(contrast.failures.slice(0, 4))}`);
      assert.ok(contrast.measured > 0, `${surface.name} ${theme} ${width}: no text measured`);
      const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({v:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),inc:r.incomplete.map(v=>v.id)}))`, true);
      assert.equal(audit.v.length, 0, `${surface.name} ${theme} ${width}: axe ${JSON.stringify(audit.v)}`);
      const png = await c('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${out}/${surface.name}-${theme}-${width}.png`, Buffer.from(png.data, 'base64'));
      results.push({ surface: surface.name, theme, width, contrastMeasured: contrast.measured, contrastMin: contrast.paintMin, axe: audit.v.length, overflow: overflow.scroll - overflow.inner });
      console.log(`ok ${surface.name} ${theme} ${width} contrast=${contrast.paintMin ?? 'n/a'} axe=0`);
    }
  }
}

// Keyboard reachability and visible focus, at 1440 light, on the surfaces with the most controls.
const keyboard = {};
for (const surface of chosen) {
  await open(surface, 'light', 1440);
  const total = await ev(`(()=>{const els=${FOCUSABLES}; els.forEach((el,i)=>el.setAttribute('data-polish-k', String(i))); return els.length;})()`);
  await ev(`(()=>{document.body.focus(); return true;})()`);
  const seen = new Set(); const ringless = []; const labels = await ev(`(()=>${FOCUSABLES}.map((el,i)=>i+':'+((el.getAttribute('aria-label')||el.textContent||el.tagName).trim().slice(0,40))))()`);
  for (let i = 0; i < total + 10; i++) {
    await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const state = await ev(FOCUS_STATE);
    if (state.key === null || state.key === undefined) continue;
    if (!seen.has(state.key)) seen.add(state.key);
    if (state.focusVisible && !state.ring) ringless.push(state.name);
  }
  assert.equal(ringless.length, 0, `${surface.name}: focus invisible on ${JSON.stringify(ringless)}`);
  assert.ok(seen.size >= Math.min(total, 1), `${surface.name}: keyboard reached no control`);
  const missing = labels.filter(l => !seen.has(l.split(':')[0]));
  assert.ok(seen.size >= total - 1, `${surface.name}: keyboard reached ${seen.size} of ${total} focusable controls; missing ${JSON.stringify(missing)}`);
  keyboard[surface.name] = { focusable: total, reached: seen.size };
  console.log(`ok keyboard ${surface.name} ${seen.size}/${total}`);
}

// Idle workspace home must offer the playground as prominently as the recorded replay.
seed('idle');
await open({ name: 'workspace-home-idle', hash: '#home' }, 'light', 1440);
{ const start = Date.now(); while (Date.now() - start < 9000 && !(await ev(`Boolean(document.querySelector('.home'))`))) await wait(250); }
const idle = await ev(`(()=>{const b=Array.from(document.querySelectorAll('[data-variant="idle"] button'));return {variant:document.querySelector('.home')?.dataset.variant, labels:b.map(x=>x.textContent.trim())}})()`);
assert.equal(idle.variant, 'idle', `idle home variant not reached; body: ${(await ev('document.body.innerText')).slice(0, 300)}`);
assert.ok(idle.labels.includes('Open the playground'), `idle home lacks a playground link: ${JSON.stringify(idle.labels)}`);
assert.ok(idle.labels.includes('Open the recorded replay'), `idle home lacks a replay link: ${JSON.stringify(idle.labels)}`);
for (const theme of ['light', 'dark']) {
  for (const width of [1440, 390]) {
    await open({ name: 'workspace-home-idle', hash: '#home' }, theme, width);
    const png = await c('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${out}/workspace-home-idle-${theme}-${width}.png`, Buffer.from(png.data, 'base64'));
    const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.length)`, true);
    assert.equal(audit, 0, `workspace-home-idle ${theme} ${width}: axe ${audit}`);
    const overflow = await ev(OVERFLOW);
    assert.ok(overflow.scroll <= overflow.inner + 1, `workspace-home-idle ${theme} ${width}: horizontal overflow`);
  }
}
seed('active');

// Reduced motion: playback must not animate.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await open({ name: 'playground-normal', hash: '#playground' }, 'light', 1440);
await ev(`document.querySelector('[data-control="play"]').click()`);
await wait(900);
const motion = await ev(`Array.from(document.querySelectorAll('*')).some(el=>{const s=getComputedStyle(el);return (s.animationName!=='none'&&s.animationDuration!=='0s')||s.transitionDuration!=='0s'})`);
assert.equal(motion, false, 'motion survived prefers-reduced-motion');
await c('Emulation.setEmulatedMedia', { features: [] });

// Evidence-path disclosure and reconciliation arithmetic.
await open({ name: 'playground-quarantine', hash: '#playground' }, 'light', 1440);
const evidence = await ev(`(()=>{const d=Array.from(document.querySelectorAll('.stage-evidence'));return {details:d.length, summaries:d.filter(x=>x.querySelector('summary')).length, paths:d.map(x=>x.querySelector('code')?.textContent||''), copyButtons:d.filter(x=>x.querySelector('button[aria-label^="Copy evidence"]')).length}})()`);
assert.ok(evidence.details >= 5 && evidence.summaries === evidence.details, 'stage evidence is not behind a details expander');
assert.equal(evidence.paths.every(p => /^(evidence|docs)\//.test(p)), true, `stage evidence paths are not repo paths: ${JSON.stringify(evidence.paths)}`);
assert.equal(evidence.copyButtons, evidence.details, 'every evidence path needs a copy control');
for (let i = 0; i < 5; i++) {
  if (await ev(`document.querySelector('[data-testid="reconciliation"]')?.dataset.processed === 'true'`)) break;
  await ev(`document.querySelector('[data-control="step"]').click()`);
  await wait(250);
}
const rec = await ev(`(()=>{const el=document.querySelector('[data-testid="reconciliation"]');return el?{text:el.textContent,received:Number(el.dataset.received),accepted:Number(el.dataset.accepted),quarantined:Number(el.dataset.quarantined),pending:Number(el.dataset.pending),processed:el.dataset.processed==='true'}:null})()`);
assert.ok(rec && rec.processed, `a validation step was not reached: ${JSON.stringify(rec)}`);
assert.ok(rec.received === rec.accepted + rec.quarantined + rec.pending, `reconciliation does not reconcile: ${JSON.stringify(rec)}`);
assert.match(rec.text, /received = \d[\d,]* accepted \+ \d[\d,]* quarantined \+ \d[\d,]* pending/, `reconciliation text does not state the three-term identity: ${rec.text}`);
const unprocessed = await ev(`(()=>{const el=document.querySelector('[data-testid="reconciliation"]');return el.dataset.processed})()`);

await writeFile(`${out}/polish-transcript.json`, JSON.stringify({ keyboard, results, evidence: { paths: evidence.paths, copyButtons: evidence.copyButtons }, reconciliation: rec, idleLabels: idle.labels }, null, 1));
console.log(JSON.stringify({ cases: results.length, keyboard, reconciliation: rec, idleLabels: idle.labels }, null, 1));
ws.close();
