#!/usr/bin/env node
/**
 * browser-concurrency.mjs — real browser rendering, interaction and concurrency.
 *
 * WHAT IT MEASURES
 *   HTTP virtual users are not browsers, so these are separate runs. Each concurrent context is a
 *   full Chromium browser context (its own renderer process) that loads the production bundle from
 *   the local static host and reports, per context:
 *     - FCP / LCP / CLS / TBT (long tasks after FCP), DOMContentLoaded, load
 *     - route-change time: landing -> #playground, measured in-page from the hash write to the
 *       playground's scrub control being present and painted
 *     - scrub responsiveness: set the step-timeline range, measure until the step label updates
 *     - playback responsiveness: click Play, measure until the step counter advances, and the
 *       observed steps/second against the 1600 ms/step 1x cadence
 *     - the asset waterfall (transfer size and duration of every request)
 *   Concurrency steps (1, 4, 8 ...) run sequentially so each step's numbers are its own.
 *
 * HOW TO RUN
 *   node frontend/scripts/load/serve-dist.mjs --port 4190 --dist frontend/dist \
 *        --artifacts evidence/demo_replay_usgs_verified_2026-12-06 &
 *   node frontend/scripts/load/browser-concurrency.mjs --port 4190 --contexts 1,4,8 \
 *        --viewports 1440x900,390x844 --out evidence/scalability/track-a/browser
 *
 * FLAGS
 *   --port N            static server port (default 4190)
 *   --contexts a,b,c    concurrent browser contexts per step (default 1,4,8)
 *   --viewports WxH,..  viewport(s) to run (default 1440x900,390x844)
 *   --out DIR           output directory
 *   --playwright DIR    playwright package directory (it is a test tool, installed outside the repo)
 *   --chrome PATH       Chromium executable
 *   --label NAME        run label
 *   --lock-note TEXT    recorded verbatim in the result file
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, loadavg, totalmem, freemem } from 'node:os';
import { join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : argv[i + 1];
};
const num = (name, def) => Number(flag(name, String(def)));

const PORT = num('port', 4190);
const CONTEXTS = String(flag('contexts', '1,4,8')).split(',').map(Number).filter(n => n > 0);
const VIEWPORTS = String(flag('viewports', '1440x900,390x844')).split(',').map(v => {
  const [w, h] = v.split('x').map(Number);
  return { width: w, height: h };
});
const OUT = flag('out', null);
const PW = flag('playwright', join(process.env.HOME, '.capy/work/gnar-retest/node_modules/playwright'));
const CHROME = flag('chrome', join(process.env.HOME, '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome'));
const LABEL = flag('label', 'browser');
const LOCK_NOTE = flag('lock-note', '');
const BASE = `http://127.0.0.1:${PORT}`;

const req = createRequire(import.meta.url);
const { chromium } = req(resolve(PW));

/** Installed before any page script: web vitals and long tasks, collected as they happen. */
const VITALS_INIT = `
  window.__vitals = { lcp: 0, cls: 0, fcp: 0, tbt: 0, longTasks: 0, shifts: 0 };
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) { window.__vitals.lcp = e.startTime + (e.duration || 0); }
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch {}
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) { window.__vitals.cls += e.value; window.__vitals.shifts += 1; }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch {}
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) { window.__vitals.tbt += Math.max(0, e.duration - 50); window.__vitals.longTasks += 1; }
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) { if (e.name === 'first-contentful-paint') window.__vitals.fcp = e.startTime; }
    }).observe({ type: 'paint', buffered: true });
  } catch {}
`;

/** One context = one browser context = one renderer process, running the whole journey. */
async function oneContext(browser, viewport, idx) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.addInitScript(VITALS_INIT);
  const out = { context: idx, viewport: `${viewport.width}x${viewport.height}` };

  const t0 = Date.now();
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 30000 });
  out.load_wall_ms = Date.now() - t0;
  await page.waitForTimeout(1200); // let LCP/CLS settle after load

  out.vitals = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paints = Object.fromEntries(performance.getEntriesByType('paint').map(p => [p.name, p.startTime]));
    return {
      fcp_ms: +(window.__vitals.fcp || paints['first-contentful-paint'] || 0).toFixed(1),
      lcp_ms: +window.__vitals.lcp.toFixed(1),
      cls: +window.__vitals.cls.toFixed(4),
      tbt_ms: +window.__vitals.tbt.toFixed(1),
      long_tasks: window.__vitals.longTasks,
      dom_content_loaded_ms: +(nav?.domContentLoadedEventEnd ?? 0).toFixed(1),
      load_ms: +(nav?.loadEventEnd ?? 0).toFixed(1)
    };
  });

  out.waterfall = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map(r => ({
        name: r.name.replace(location.origin, ''),
        type: r.initiatorType,
        start_ms: +r.startTime.toFixed(1),
        duration_ms: +r.duration.toFixed(1),
        transfer_bytes: r.transferSize,
        encoded_bytes: r.encodedBodySize
      }))
  );

  // Route change: landing -> playground, timed inside the page.
  out.route_change = await page.evaluate(async () => {
    const before = performance.now();
    location.hash = '#playground';
    const sel = '[data-playback-status]';
    const seen = () => document.querySelector(sel) && document.querySelector('.pg-scrub-range');
    while (!seen()) await new Promise(r => requestAnimationFrame(r));
    // one rAF after the control exists, so the style/layout for it has been applied
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    return { to_playground_ms: +(performance.now() - before).toFixed(1) };
  });

  // Scrub responsiveness: move the step timeline and wait for the label to change.
  out.scrub = await page.evaluate(async () => {
    const range = document.querySelector('.pg-scrub-range');
    const label = () => document.querySelector('.pg-scrub-label')?.textContent ?? '';
    const before = label();
    const t = performance.now();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(range, String(Math.min(range.max, Number(range.value) + 2)));
    range.dispatchEvent(new Event('input', { bubbles: true }));
    range.dispatchEvent(new Event('change', { bubbles: true }));
    while (label() === before) await new Promise(r => requestAnimationFrame(r));
    return { to_label_update_ms: +(performance.now() - t).toFixed(1), from: before, to: label() };
  });

  // Playback: click Play, wait for the counter to advance, then watch the cadence for 5 s.
  out.playback = await page.evaluate(async () => {
    const btn = [...document.querySelectorAll('button')].find(b => /^(play|resume)$/i.test(b.textContent.trim()));
    const label = () => document.querySelector('.pg-scrub-label')?.textContent ?? '';
    const before = label();
    const t = performance.now();
    btn.click();
    while (label() === before) await new Promise(r => requestAnimationFrame(r));
    const first_advance_ms = performance.now() - t;
    const startLabel = label();
    const steps = [];
    let last = startLabel;
    const until = performance.now() + 5000;
    while (performance.now() < until) {
      await new Promise(r => requestAnimationFrame(r));
      const cur = label();
      if (cur !== last) {
        steps.push(performance.now());
        last = cur;
      }
    }
    const gaps = steps.slice(1).map((v, i) => v - steps[i]);
    return {
      first_advance_ms: +first_advance_ms.toFixed(1),
      steps_in_5s: steps.length,
      mean_interval_ms: gaps.length ? +(gaps.reduce((a, b) => a + b, 0) / gaps.length).toFixed(1) : null,
      max_interval_ms: gaps.length ? +Math.max(...gaps).toFixed(1) : null
    };
  });

  await context.close();
  return out;
}

/** Applies to the whole measurement: sample host resources before and after each step. */
const hostSnapshot = () => ({
  load1: +loadavg()[0].toFixed(2),
  free_mb: Math.round(freemem() / 1048576),
  total_mb: Math.round(totalmem() / 1048576)
});

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const quant = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] : 0;
};
const r1 = v => +Number(v).toFixed(1);

const main = async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu-sandbox', '--mute-audio']
  });
  const version = browser.version();
  const steps = [];
  for (const viewport of VIEWPORTS) {
    for (const n of CONTEXTS) {
      const before = hostSnapshot();
      const t0 = Date.now();
      const runs = await Promise.all(
        Array.from({ length: n }, (_, i) => oneContext(browser, viewport, i).catch(e => ({ context: i, error: String(e).slice(0, 300) })))
      );
      const wall = (Date.now() - t0) / 1000;
      const after = hostSnapshot();
      const ok = runs.filter(r => !r.error);
      const pick = (f) => ok.map(f);
      const step = {
        viewport: `${viewport.width}x${viewport.height}`,
        contexts: n,
        contexts_ok: ok.length,
        errors: runs.filter(r => r.error),
        step_wall_seconds: +wall.toFixed(2),
        lock_note: LOCK_NOTE,
        host_before: before,
        host_after: after,
        summary: {
          fcp_ms: { mean: r1(mean(pick(r => r.vitals.fcp_ms))), p95: r1(quant(pick(r => r.vitals.fcp_ms), 95)), max: r1(Math.max(0, ...pick(r => r.vitals.fcp_ms))) },
          lcp_ms: { mean: r1(mean(pick(r => r.vitals.lcp_ms))), p95: r1(quant(pick(r => r.vitals.lcp_ms), 95)), max: r1(Math.max(0, ...pick(r => r.vitals.lcp_ms))) },
          cls: { mean: +mean(pick(r => r.vitals.cls)).toFixed(4), max: +Math.max(0, ...pick(r => r.vitals.cls)).toFixed(4) },
          tbt_ms: { mean: r1(mean(pick(r => r.vitals.tbt_ms))), p95: r1(quant(pick(r => r.vitals.tbt_ms), 95)), max: r1(Math.max(0, ...pick(r => r.vitals.tbt_ms))) },
          dcl_ms: { mean: r1(mean(pick(r => r.vitals.dom_content_loaded_ms))), max: r1(Math.max(0, ...pick(r => r.vitals.dom_content_loaded_ms))) },
          load_ms: { mean: r1(mean(pick(r => r.vitals.load_ms))), max: r1(Math.max(0, ...pick(r => r.vitals.load_ms))) },
          route_change_ms: { mean: r1(mean(pick(r => r.route_change.to_playground_ms))), max: r1(Math.max(0, ...pick(r => r.route_change.to_playground_ms))) },
          scrub_ms: { mean: r1(mean(pick(r => r.scrub.to_label_update_ms))), max: r1(Math.max(0, ...pick(r => r.scrub.to_label_update_ms))) },
          playback_first_advance_ms: { mean: r1(mean(pick(r => r.playback.first_advance_ms))), max: r1(Math.max(0, ...pick(r => r.playback.first_advance_ms))) },
          playback_mean_interval_ms: { mean: r1(mean(pick(r => r.playback.mean_interval_ms).filter(v => v !== null))) },
          playback_steps_in_5s: { mean: r1(mean(pick(r => r.playback.steps_in_5s))) }
        },
        runs
      };
      steps.push(step);
      process.stderr.write(
        `[${LABEL}] ${step.viewport} contexts=${n} ok=${ok.length} fcp=${step.summary.fcp_ms.mean} lcp=${step.summary.lcp_ms.mean} tbt=${step.summary.tbt_ms.mean} cls=${step.summary.cls.mean} route=${step.summary.route_change_ms.mean} scrub=${step.summary.scrub_ms.mean} wall=${wall}s\n`
      );
    }
  }
  await browser.close();

  const result = {
    label: LABEL,
    chromium: version,
    chrome_path: CHROME,
    playwright: JSON.parse(readFileSync(join(PW, 'package.json'), 'utf8')).version,
    host: { cpus: cpus().length, total_mb: Math.round(totalmem() / 1048576) },
    steps
  };
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `${LABEL}.json`), JSON.stringify(result, null, 2));
    const head = 'viewport,contexts,contexts_ok,fcp_ms,lcp_ms,cls,tbt_ms,dcl_ms,load_ms,route_change_ms,scrub_ms,playback_first_advance_ms,playback_mean_interval_ms,step_wall_s\n';
    const body = steps
      .map(s =>
        [
          s.viewport,
          s.contexts,
          s.contexts_ok,
          s.summary.fcp_ms.mean,
          s.summary.lcp_ms.mean,
          s.summary.cls.mean,
          s.summary.tbt_ms.mean,
          s.summary.dcl_ms.mean,
          s.summary.load_ms.mean,
          s.summary.route_change_ms.mean,
          s.summary.scrub_ms.mean,
          s.summary.playback_first_advance_ms.mean,
          s.summary.playback_mean_interval_ms.mean,
          s.step_wall_seconds
        ].join(',')
      )
      .join('\n');
    writeFileSync(join(OUT, `${LABEL}.csv`), head + body + '\n');
  }
  process.stdout.write(JSON.stringify(result.steps.map(s => ({ viewport: s.viewport, contexts: s.contexts, ok: s.contexts_ok, ...s.summary })), null, 2) + '\n');
};

main().catch(err => {
  console.error(err);
  process.exit(1);
});
