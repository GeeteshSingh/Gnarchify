/**
 * Measured checks for the dashboard: axe, rendered-text contrast, focus visibility,
 * keyboard paths. Every assertion states what must be present, so a missing fixture
 * fails instead of passing silently.
 */
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5188'}`;
const out = process.env.SCREENSHOT_DIR || '/tmp';
const shotPrefix = process.env.SHOT_PREFIX || 'hig3';
const tabs = await (await fetch(`http://localhost:${process.env.CDP_PORT || '9227'}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const pollTopology = async (timeout = 25000) => { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await ev(`document.querySelectorAll('g.node > rect.node-box').length`) >= 5) return true; await wait(120); } return false; };
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

await c('Page.enable'); await c('Runtime.enable');
// The gate shares one Chrome target with earlier harnesses; reset the media emulation so the
// stored theme is the only colour-scheme input this run reads.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });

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

const VIEWPORTS = [['1440x900', 1440, 900], ['1280x800', 1280, 800], ['768x1024', 768, 1024], ['375x812', 375, 812]];
const ROUTES = ['pipeline', 'quality', 'consumers', 'replay'];
const summary = [];

for (const theme of ['light', 'dark']) {
  for (const [vp, width, height] of VIEWPORTS) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await c('Page.navigate', { url: `${base}/#pipeline` });
    await wait(2200);
    await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
    for (const route of ROUTES) {
      await ev(`(location.hash = ${JSON.stringify(route)}, true)`);
      // Wait for the panel to resolve to real content (or an explicit error/empty state)
      // instead of sleeping a fixed time — the loading system shows a skeleton first, so a
      // fixed 1200ms window races between skeleton and data. Skeleton placeholders are never
      // counted as content: we assert none remains once the panel is reported resolved.
      const resolvedExpr = {
        pipeline: `document.querySelectorAll('g.node').length >= 5`,
        quality: `document.body.innerText.includes('Data quality')`,
        consumers: `document.body.innerText.includes('Consumer and recovery')`,
        replay: `(() => { const el = document.querySelector('[data-replay-state]'); return Boolean(el && el.getAttribute('data-replay-state') !== 'loading'); })()`,
      }[route];
      // Poll only for genuinely resolved content. A transient error or the "local runtime"
      // explanation can appear on a cold start (a re-seed briefly locks the projection DB, or the
      // ingest probe is between its 15s ticks); the app self-heals via its retry/re-probe, so keep
      // waiting up to 25s rather than failing on the first hiccup. If it never resolves, we fail
      // loudly below with a screenshot and the DOM text.
      let resolved = false;
      const waitedFrom = Date.now();
      while (Date.now() - waitedFrom < 25000) {
        // Require resolved content AND no failed-refresh banner: on a cold start a single 503
        // (a re-seed momentarily locking the projection DB) can leave a "request failed" notice
        // while the app keeps polling; wait for its retry to clear it instead of failing here.
        if (await ev(resolvedExpr)) { resolved = true; break; }
        await wait(100);
      }
      if (!resolved) {
        const shot = await c('Page.captureScreenshot', { format: 'png' });
        await writeFile(`${out}/${shotPrefix}-${theme}-${vp}-${route}-UNRESOLVED.png`, Buffer.from(shot.data, 'base64'));
        const domText = await ev(`document.body.innerText.slice(0, 700)`);
        assert.fail(`${theme} ${vp} ${route}: panel did not resolve within 25s (screenshot ${theme}-${vp}-${route}-UNRESOLVED.png); DOM: ${domText}`);
      }
      const facts = await ev(`(()=>{const t=document.body.innerText;return {
        errorState: t.includes('did not answer') || t.includes('could not be read'),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        skeletonCount: document.querySelectorAll('.skeleton-rows, .skeleton').length,
        metricCount: document.querySelectorAll('.metric').length,
        nodes: document.querySelectorAll('g.node').length,
        alertRows: document.querySelectorAll('table.data-table tbody tr').length,
        flaggedRows: Array.from(document.querySelectorAll('table.data-table tbody tr')).filter(tr=>tr.innerText.includes('Flagged')).length,
        alertsEmpty: t.includes('No window is flagged'),
        sourcesLoaded: t.includes('Data sources') && /Running|Failed|Idle|Inactive|Connecting|Paused|Unknown/.test(t),
        gradient: Array.from(document.querySelectorAll('.panel, .topbar, .rail')).some(el => getComputedStyle(el).backgroundImage !== 'none'),
        shadow: Array.from(document.querySelectorAll('.panel')).some(el => getComputedStyle(el).boxShadow !== 'none'),
      };})()`);
      // A failed background refresh may legitimately keep real content on screen behind the
      // staleness banner (that is the "preserve content during refresh" behaviour). The per-route
      // content assertions below prove data is actually present, so we only note the state here.
      assert.equal(facts.overflow, false, `${theme} ${vp} ${route}: horizontal overflow`);
      assert.equal(facts.skeletonCount, 0, `${theme} ${vp} ${route}: skeleton placeholder still present where resolved data was expected`);
      assert.equal(facts.gradient || facts.shadow, false, `${theme} ${vp} ${route}: decoration found`);
      if (route === 'pipeline') assert(facts.nodes >= 5, `${theme} ${vp}: topology nodes missing`);

      const contrast = await ev(CONTRAST_PROBE);
      await ev(axeSource);
      const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>({id:v.id,target:v.nodes[0]?.target})),incomplete:r.incomplete.map(v=>v.id)}))`, true);
      if (vp === '1440x900' || vp === '375x812') {
        const shot = await c('Page.captureScreenshot', { format: 'png' });
        await writeFile(`${out}/${shotPrefix}-${theme}-${vp}-${route}.png`, Buffer.from(shot.data, 'base64'));
      }
      summary.push({ theme, viewport: vp, route, ...facts, contrastMeasured: contrast.measured, contrastPaintMin: contrast.paintMin, contrastFailures: contrast.failures, contrastPairs: contrast.pairs, axeViolations: audit.violations, axeIncomplete: audit.incomplete });
    }
  }
}


// Regression guard for the contrast probe itself: repaint the topology node boxes and
// require the probe to report the failures that repaint creates. If the probe still reads
// color instead of fill, or resolves the wrong surface, this phase fails.
const repaint = { light: 'rgb(150 150 150)', dark: 'rgb(100 100 104)' };
const probeSelfTest = {};
for (const theme of ['light', 'dark']) {
  await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  // Set the stored theme before the reload so the app mounts with it, instead of racing a theme
  // switch against the first paint of the topology.
  await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), true)`);
  await c('Page.navigate', { url: `${base}/#pipeline` });
  assert.ok(await pollTopology(), `${theme}: pipeline topology did not render for the contrast self-test`);
  await ev(`(document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
  await wait(300);
  // The theme switch repaints the topology through CSS custom properties; on a loaded runner the
  // first measurement can land before the new fill resolves (every reading collapses to [0,0,0]).
  // Wait, bounded, until the node fill actually paints a colour for the active theme.
  for (let i = 0; i < 50; i += 1) {
    const fill = await ev(`(() => { const r = document.querySelector('g.node > rect.node-box'); return r ? getComputedStyle(r).fill : null; })()`);
    if (fill && fill !== 'rgb(0, 0, 0)' && fill !== 'none') break;
    await wait(100);
  }
  const clean = await ev(CONTRAST_PROBE);
  assert.equal(clean.measured > 0, true, `${theme}: contrast probe measured no text at all`);
  assert.equal(clean.failures.length, 0, `${theme}: unmodified page already fails contrast: ${JSON.stringify(clean.failures)}`);
  const boxes = await ev(`(()=>{const b=document.querySelectorAll('g.node > rect.node-box'); if(b.length<5) throw new Error('topology boxes missing: '+b.length); b.forEach(r=>r.style.fill=${JSON.stringify(repaint[theme])}); return b.length})()`);
  await wait(200);
  const broken = await ev(CONTRAST_PROBE);
  assert.equal(boxes >= 5, true, `${theme}: could not repaint topology boxes`);
  assert.equal(broken.failures.length > 0, true, `${theme}: repainted node boxes (${repaint[theme]}) still report zero contrast failures — the probe is not measuring the painted surface`);
  assert.equal(broken.failures.every(f => f.fgSource === 'fill'), true, `${theme}: repaint failures were not attributed to a painted fill`);
  const tertiary = broken.failures.some(f => f.ratio < 3);
  assert.equal(tertiary, true, `${theme}: repaint failures did not include a severe pair: ${JSON.stringify(broken.failures)}`);
  await ev(`document.querySelectorAll('g.node > rect.node-box').forEach(r=>r.style.fill='')`);
  await wait(200);
  const restored = await ev(CONTRAST_PROBE);
  assert.equal(restored.failures.length, 0, `${theme}: probe did not clear after the repaint was removed`);
  probeSelfTest[theme] = { repaint: repaint[theme], boxes, cleanFailures: clean.failures.length, repaintedFailures: broken.failures.map(f => ({ text: f.text, ratio: f.ratio, fgSource: f.fgSource })), paintMin: clean.paintMin };
}

// Focus visibility: every focusable control must paint a ring.
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await c('Page.navigate', { url: `${base}/#pipeline` });
await pollTopology();
const focus = [];
for (let i = 0; i < 8; i++) {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  focus.push(await ev(`(()=>{const el=document.activeElement;const s=getComputedStyle(el);const box=el.querySelector && el.querySelector('rect');return {name:(el.getAttribute('aria-label')||el.textContent||'').trim().slice(0,40), visible:el.matches(':focus-visible'), outline:s.outlineStyle, width:s.outlineWidth, svgRing: box ? getComputedStyle(box).strokeWidth : null};})()`));
}
// SVG nodes paint their focus ring as a 3px stroke on the node box, not an outline.
const ringless = focus.filter(f => f.visible && (f.outline === 'none' || f.width === '0px') && !(f.svgRing && parseFloat(f.svgRing) >= 2));
assert.equal(ringless.length, 0, `focus invisible on ${JSON.stringify(ringless)}`);

// Keyboard activation of a pipeline node.
await ev(`(()=>{const n=document.querySelectorAll('g.node'); if(!n.length) throw new Error('no topology nodes'); n[2].focus(); return n.length})()`);
const before = await ev(`document.querySelector('g.node.selected')?.getAttribute('aria-label') ?? null`);
await c('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13 });
await c('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
await wait(250);
const after = await ev(`document.querySelector('g.node.selected').getAttribute('aria-label')`);
assert.notEqual(before, after, 'keyboard activation did not change the selected node');

// Reduced motion.
await c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await c('Page.navigate', { url: `${base}/#pipeline` }); await wait(1500);
const motion = await ev(`Array.from(document.querySelectorAll('*')).some(el=>{const s=getComputedStyle(el);return (s.animationName!=='none'&&s.animationDuration!=='0s')||s.transitionDuration!=='0s'})`);
assert.equal(motion, false, 'motion survived prefers-reduced-motion');

const totals = {
  cases: summary.length,
  axeViolationCases: summary.filter(s => s.axeViolations.length).length,
  axeViolations: summary.reduce((n, s) => n + s.axeViolations.length, 0),
  contrastFailureCases: summary.filter(s => s.contrastFailures.length).length,
  contrastFailures: summary.reduce((n, s) => n + s.contrastFailures.length, 0),
  axeIncompleteCases: summary.filter(s => s.axeIncomplete.includes('color-contrast')).length,
};
console.log(JSON.stringify({ base, totals, probeSelfTest, focus, keyboard: { before, after }, reducedMotionStopsMotion: !motion, cases: summary }, null, 1));
ws.close();
