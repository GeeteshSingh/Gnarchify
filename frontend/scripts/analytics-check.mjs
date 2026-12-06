/**
 * Browser harness for the analytics and anomaly-evidence controls.
 *
 * Drives the real dashboard against the real API and asserts the rendered numbers equal the
 * endpoint's numbers for two different source/window selections. Also runs axe and a painted
 * contrast probe in light and dark, captures screenshots and writes a source-change transcript.
 *
 * Requires: LIVE API (LIVELENS_API_BASE, default 127.0.0.1:8129), Vite dev server
 * (LIVELENS_FRONTEND_PORT, default 5288), Chrome with remote debugging (CDP_PORT, default 9444).
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const api = process.env.LIVELENS_API_BASE || 'http://127.0.0.1:8129';
const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5288'}`;
const cdpPort = process.env.CDP_PORT || '9444';
const out = process.env.SHOT_DIR || 'evidence';
const prefix = process.env.SHOT_PREFIX || 'analytics_2026-12-07';

const tabs = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const axeSource = await readFile(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');

const dig = text => String(text).replace(/[,\s]/g, '');
const textOf = sel => ev(`(document.querySelector(${JSON.stringify(sel)})?.textContent ?? null)`);
const setSelect = (sel, value) => ev(`(() => {
  const el = document.querySelector(${JSON.stringify(sel)});
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(el, ${JSON.stringify(String(value))});
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value;
})()`);

async function waitFor(fn, label, timeout = 12000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await fn()) return;
    await wait(200);
  }
  throw new Error(`timed out waiting for ${label}`);
}

async function endpoint(url) {
  const response = await fetch(`${api}${url}`);
  assert.equal(response.status, 200, `${url} did not answer 200`);
  return response.json();
}

async function readScenario(source, windowMinutes) {
  const analytics = await endpoint(`/metrics/analytics?source=${encodeURIComponent(source)}&window_minutes=${windowMinutes}`);
  const anomalies = await endpoint(`/metrics/anomalies?source=${encodeURIComponent(source)}`);
  const scored = anomalies.windows.filter(row => row.status === 'scored');
  const last = scored[scored.length - 1];
  return {
    analytics,
    anomalies,
    expected: {
      rate: analytics.measured_event_rate_per_minute === null ? '—' : analytics.measured_event_rate_per_minute.toFixed(2),
      total: analytics.total_events,
      windows: analytics.observed_windows,
      threshold: anomalies.threshold,
      latest: last ? last.score.toFixed(2) : '—',
      flagged: anomalies.windows.filter(row => row.is_anomaly === true).length,
      warmup: anomalies.windows.filter(row => row.status === 'insufficient_baseline').length,
    },
  };
}

async function selectAndVerify(source, windowMinutes) {
  const scenario = await readScenario(source, windowMinutes);
  const { expected } = scenario;
  await setSelect('#analytics-source', source);
  await setSelect('#analytics-window', String(windowMinutes));
  await waitFor(async () => dig(await textOf('[data-testid="analytics-rate"]')) === dig(expected.rate), `rate for ${source}/${windowMinutes}`);
  await waitFor(async () => dig(await textOf('[data-testid="anomaly-threshold"]')) === dig(expected.threshold), `anomaly threshold for ${source}`);
  const rendered = {
    rate: await textOf('[data-testid="analytics-rate"]'),
    total: await textOf('[data-testid="analytics-total"]'),
    windows: await textOf('[data-testid="analytics-windows"]'),
    threshold: await textOf('[data-testid="anomaly-threshold"]'),
    latest: await textOf('[data-testid="anomaly-latest-score"]'),
    flagged: await textOf('[data-testid="anomaly-flagged"]'),
    warmup: await textOf('[data-testid="anomaly-warmup"]'),
    source: await ev(`document.querySelector('#analytics-source').value`),
    window: await ev(`document.querySelector('#analytics-window').value`),
  };
  assert.equal(rendered.source, source);
  assert.equal(rendered.window, String(windowMinutes));
  assert.equal(dig(rendered.rate), dig(expected.rate), 'rendered event rate equals endpoint rate');
  assert.equal(dig(rendered.total), dig(expected.total), 'rendered total equals endpoint total');
  assert.equal(dig(rendered.windows), dig(expected.windows), 'rendered window count equals endpoint window count');
  assert.equal(dig(rendered.threshold), dig(expected.threshold), 'rendered threshold equals endpoint threshold');
  assert.equal(dig(rendered.latest), dig(expected.latest), 'rendered latest score equals endpoint score');
  assert.equal(dig(rendered.flagged), dig(expected.flagged), 'rendered flagged count equals endpoint count');
  assert.equal(dig(rendered.warmup), dig(expected.warmup), 'rendered warm-up count equals endpoint count');
  return { source, windowMinutes, rendered, expected };
}

const CONTRAST_PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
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
    if (fgSource === 'fill') pairs.push({ text: text.slice(0, 24), ratio: Number(ratio.toFixed(2)) });
    if (ratio < (large ? 3 : 4.5)) failures.push(record);
  }
  const min = pairs.length ? Math.min(...pairs.map(p => p.ratio)) : null;
  return { failures, measured, paintMin: min };
})()`;

await c('Page.enable'); await c('Runtime.enable');
await mkdir(out, { recursive: true });

const checks = [];
const transcript = [];
let accessibility = {};

for (const theme of ['light', 'dark']) {
  for (const [vp, width, height] of [['1440x900', 1440, 900], ['390x844', 390, 844]]) {
    await c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await c('Page.navigate', { url: `${base}/#overview` });
    await wait(1200);
    await ev(`(localStorage.setItem('livelens.theme', ${JSON.stringify(theme)}), document.documentElement.dataset.theme = ${JSON.stringify(theme)}, true)`);
    await waitFor(async () => (await ev(`document.querySelector('#analytics-source')?.value ?? ''`)) !== '', 'sources to load');
    await waitFor(async () => (await textOf('[data-testid="data-mode-badge"]')) !== 'DATA MODE · checking', 'ingest data mode');
    const badge = await textOf('[data-testid="data-mode-badge"]');
    assert.match(badge, /^(LIVE|IDLE|REPLAY) · (operator set|derived from sources)$/, `unexpected data-mode badge: ${badge}`);
    const tiles = await ev(`(() => { const t = document.body.innerText; return { silver: t.includes('Silver records retained'), windows: t.includes('Recorded minute windows'), reconcile: t.includes('The events table is empty while') }; })()`);
    assert(tiles.silver && tiles.windows, 'metric tiles name their distinct sources');
    assert(tiles.reconcile, 'an empty events table beside recorded windows is reconciled explicitly');
    const first = await selectAndVerify('wikimedia.recentchange', 1);
    const second = await selectAndVerify('usgs.earthquake.summary', 15);
    checks.push({ theme, viewport: vp, first, second });

    const overflow = await ev(`document.documentElement.scrollWidth > innerWidth + 1`);
    assert.equal(overflow, false, `${theme} ${vp}: horizontal overflow`);
    const contrast = await ev(CONTRAST_PROBE);
    assert.deepEqual(contrast.failures, [], `${theme} ${vp}: painted contrast failures`);

    await ev(axeSource);
    const audit = await ev(`axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>({violations:r.violations.map(v=>v.id)}))`, true);
    assert.deepEqual(audit.violations, [], `${theme} ${vp}: axe violations`);
    accessibility[`${theme}_${vp}`] = { contrastMin: contrast.paintMin, measured: contrast.measured, axe: audit.violations };

    const shot = await c('Page.captureScreenshot', { format: 'png' });
    await writeFile(`${out}/${prefix}_${theme}_${vp}.png`, Buffer.from(shot.data, 'base64'));

    if (theme === 'light' && vp === '1440x900') {
      transcript.push({
        step: 'initial',
        source: first.rendered.source,
        window: first.rendered.window,
        rate: first.rendered.rate,
        total: first.rendered.total,
        windows: first.rendered.windows,
        latestAnomalyScore: first.rendered.latest,
        flagged: first.rendered.flagged,
      });
      await setSelect('#analytics-source', 'usgs.earthquake.summary');
      await setSelect('#analytics-window', '15');
      await waitFor(async () => (await ev(`document.querySelector('#analytics-source').value`)) === 'usgs.earthquake.summary' && dig(await textOf('[data-testid="analytics-rate"]')) === dig(second.expected.rate), 'source change to render');
      transcript.push({
        step: 'after source change',
        source: await ev(`document.querySelector('#analytics-source').value`),
        window: await ev(`document.querySelector('#analytics-window').value`),
        rate: await textOf('[data-testid="analytics-rate"]'),
        total: await textOf('[data-testid="analytics-total"]'),
        windows: await textOf('[data-testid="analytics-windows"]'),
        latestAnomalyScore: await textOf('[data-testid="anomaly-latest-score"]'),
        flagged: await textOf('[data-testid="anomaly-flagged"]'),
      });
    }
  }
}

await writeFile(`${out}/${prefix}_transcript.json`, JSON.stringify(transcript, null, 2));
console.log(JSON.stringify({ base, api, dataModeBadge: await textOf('[data-testid="data-mode-badge"]'), checks, accessibility, transcript, screenshots: 4 }, null, 1));
ws.close();
