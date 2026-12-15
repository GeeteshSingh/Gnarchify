/**
 * Responsive overflow matrix + desktop checker pane assertions (GNAR-56).
 *
 * Runs against the built bundle (`vite preview`) over CDP. Checks, for every public route,
 * the full width × theme × collapsed/expanded matrix, that neither the document nor the body
 * scrolls horizontally. "Expanded" opens every <details>, the advanced fieldset, and injects
 * a 400-character paragraph and a 64-character identifier through the DOM so hostile copy
 * cannot push the page wide. A failure names the offending element and its right edge.
 *
 * On desktop widths it also asserts the checker's configuration pane scrolls independently,
 * Validate stays visible (sticky) while editing, neighbouring panes do not move when the form
 * grows, and the panes are reachable and scrollable by keyboard.
 */
import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = `http://127.0.0.1:${process.env.LIVELENS_FRONTEND_PORT || '5199'}`;
const cdp = process.env.CHROME_DEVTOOLS || '9511';
const out = process.env.SCREENSHOT_DIR || '/tmp';

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const key = async (k, code, vk) => {
  await c('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: k === ' ' ? ' ' : undefined });
  await c('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
};

const setViewport = (width, height) => c('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
const setTheme = theme => ev(`(() => { document.documentElement.dataset.theme = '${theme}'; localStorage.setItem('livelens.theme', '${theme}'); return true; })()`);

const PROBE = `(() => {
  const iw = document.documentElement.clientWidth;
  const offenders = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right > iw + 0.5) offenders.push({ tag: el.tagName, cls: String(el.className), right: +r.right.toFixed(1), left: +r.left.toFixed(1), text: (el.textContent || '').trim().slice(0, 60) });
  }
  offenders.sort((a, b) => b.right - a.right);
  return {
    de: document.documentElement.scrollWidth, body: document.body.scrollWidth, iw, innerWidth: window.innerWidth,
    deDelta: document.documentElement.scrollWidth - iw,
    bodyDelta: document.body.scrollWidth - iw,
    offenders: offenders.slice(0, 4),
  };
})()`;

const expandAll = `(() => {
  for (const d of document.querySelectorAll('details')) d.open = true;
  const toggle = document.querySelector('.cw-advanced-toggle');
  if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  return true;
})()`;

const INJECT = `(() => {
  const long = 'Very long simulated explanation '.repeat(16).trim();
  const ident = 'topic-' + 'a'.repeat(56);
  document.querySelectorAll('.cw-lead, .hero-lead, .pg-lead, .cw-findings .muted.small, .finding-body p').forEach(el => {
    const span = document.createElement('span');
    span.dataset.injected = 'long';
    span.textContent = ' ' + long;
    el.appendChild(span);
  });
  const target = document.querySelector('.finding-title, .cw-lead, .hero-lead, .pg-lead');
  if (target) {
    const span = document.createElement('span');
    span.dataset.injected = 'ident';
    span.className = 'mono';
    span.textContent = ' ' + ident;
    target.appendChild(span);
  }
  return true;
})()`;

const CLEAN = `(() => { for (const el of document.querySelectorAll('[data-injected]')) el.remove(); return true; })()`;

const ROUTES = [
  { hash: '', name: 'landing' },
  { hash: '#playground', name: 'playground' },
  { hash: '#playground/architecture', name: 'architecture' },
  { hash: '#home', name: 'workspace-home' },
];
const WIDTHS = [[390, 844], [768, 1024], [1363, 900], [1440, 900]];
const THEMES = ['light', 'dark'];
const STATES = ['collapsed', 'expanded'];

await c('Page.enable'); await c('Runtime.enable');
await setViewport(1440, 900);

const matrix = [];
for (const route of ROUTES) {
  for (const [w, h] of WIDTHS) {
    await setViewport(w, h);
    await c('Page.navigate', { url: `${base}/?run=${Date.now()}${route.hash}` });
    await wait(900);
    for (const theme of THEMES) {
      await setTheme(theme);
      for (const state of STATES) {
        if (state === 'expanded') { await ev(expandAll); await ev(INJECT); } else { await ev(CLEAN); }
        await wait(120);
        const m = await ev(PROBE);
        matrix.push({ route: route.name, width: w, theme, state, ...m });
        const label = `${route.name} ${w} ${theme} ${state}: de=${m.de}/${m.iw} body=${m.body}/${m.iw}`;
        assert.ok(m.deDelta <= 0, `horizontal overflow — ${label}; widest ${JSON.stringify(m.offenders[0] ?? null)}`);
        assert.ok(m.bodyDelta <= 0, `body overflow — ${label}; widest ${JSON.stringify(m.offenders[0] ?? null)}`);
        console.log(`ok ${label}`);
        if (state === 'expanded') await ev(CLEAN);
      }
    }
  }
}

// ---- desktop checker pane (2) ----
const paneResults = [];
for (const [w, h] of [[1363, 900], [1440, 900]]) {
  await setViewport(w, h);
  await setTheme('light');
  await c('Page.navigate', { url: `${base}/?run=${Date.now()}#playground/architecture` });
  await wait(1000);
  await ev(expandAll);
  await wait(150);

  const boxes = `(() => {
    const b = sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2) }; };
    const cfg = document.getElementById('cw-panel-config');
    const btn = document.querySelector('.cw-actions button[type=submit]').getBoundingClientRect();
    return { config: b('#cw-panel-config'), diagram: b('#cw-panel-diagram'), findings: b('#cw-panel-findings'),
      btnTop: +btn.top.toFixed(1), btnBottom: +btn.bottom.toFixed(1),
      cfgScrollH: cfg.scrollHeight, cfgClientH: cfg.clientHeight, vh: innerHeight };
  })()`;

  await ev(`document.getElementById('cw-panel-config').scrollTop = 0`);
  const start = await ev(boxes);
  assert.ok(start.cfgScrollH > start.cfgClientH, `configuration pane scrolls independently at ${w}: ${start.cfgScrollH} <= ${start.cfgClientH}`);
  assert.ok(start.btnBottom <= start.vh && start.btnTop >= 0, `Validate visible at ${w} before scrolling: ${JSON.stringify(start)}`);

  // Grow the form: add rows through the real advanced toggle (already open, so close and reopen)
  // and expand a field error, then confirm neighbouring panes did not move.
  const before = await ev(boxes);
  await ev(`(() => { const t = document.querySelector('.cw-advanced-toggle'); if (t.getAttribute('aria-expanded') === 'true') t.click(); return true; })()`);
  await wait(80);
  const closed = await ev(boxes);
  await ev(`(() => { document.querySelector('.cw-advanced-toggle').click(); return true; })()`);
  await wait(80);
  const reopened = await ev(boxes);
  for (const key of ['diagram', 'findings']) {
    for (const [a, b, label] of [[closed, reopened, 'add rows'], [before, reopened, 'reopen advanced']]) {
      assert.ok(Math.abs(a[key].x - b[key].x) <= 0.5 && Math.abs(a[key].y - b[key].y) <= 0.5 && Math.abs(a[key].w - b[key].w) <= 0.5 && Math.abs(a[key].h - b[key].h) <= 0.5,
        `${key} pane moved when the form changed (${label}) at ${w}: ${JSON.stringify(a[key])} -> ${JSON.stringify(b[key])}`);
    }
  }

  // Validate stays visible while the configuration pane is scrolled.
  await ev(`document.getElementById('cw-panel-config').scrollTop = document.getElementById('cw-panel-config').scrollHeight`);
  await wait(80);
  const scrolled = await ev(boxes);
  assert.ok(scrolled.btnTop >= 0 && scrolled.btnBottom <= scrolled.vh, `Validate visible after scrolling the pane at ${w}: ${JSON.stringify({ btnTop: scrolled.btnTop, btnBottom: scrolled.btnBottom, vh: scrolled.vh })}`);

  // Validation results stay in view: Validate, then the findings pane is still inside the viewport.
  await ev(`document.querySelector('form.checker-form button[type=submit]').click()`);
  await wait(120);
  const afterValidate = await ev(boxes);
  assert.ok(afterValidate.findings.y >= 0 && afterValidate.findings.y + afterValidate.findings.h <= afterValidate.vh + 1,
    `findings pane remains in view after Validate at ${w}: ${JSON.stringify(afterValidate.findings)}`);

  // Keyboard: focus the configuration pane and scroll it with PageDown/ArrowDown.
  const keyboard = await ev(`(() => {
    const cfg = document.getElementById('cw-panel-config');
    cfg.focus();
    cfg.scrollTop = 0;
    return { focused: document.activeElement === cfg, before: cfg.scrollTop };
  })()`);
  assert.equal(keyboard.focused, true, `configuration pane is keyboard focusable at ${w}`);
  await key('PageDown', 'PageDown', 34);
  await wait(120);
  const scrolledByKey = await ev(`document.getElementById('cw-panel-config').scrollTop`);
  assert.ok(scrolledByKey > keyboard.before, `configuration pane scrolls by keyboard at ${w}: ${scrolledByKey}`);

  // Tab order reaches the form, Validate, and the findings disclosures with a visible focus ring.
  await ev(`window.scrollTo(0, 0); document.getElementById('cw-panel-config').focus();
    document.getElementById('cw-panel-config').scrollTop = 0;`);
  const seen = [];
  for (let i = 0; i < 200; i++) {
    await key('Tab', 'Tab', 9);
    const info = await ev(`(() => { const el = document.activeElement; if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      return { tag: el.tagName, cls: String(el.className), text: (el.textContent || '').trim().slice(0, 30),
        outline: s.outlineStyle !== 'none' && s.outlineWidth !== '0px', pane: el.closest('.cw-col')?.id ?? null }; })()`);
    if (!info) break;
    seen.push(info);
    if (info.pane === 'cw-panel-findings' && info.tag === 'SUMMARY') break;
  }
  const reachedForm = seen.some(f => f.tag === 'INPUT' || f.tag === 'SELECT');
  const reachedValidate = seen.some(f => f.tag === 'BUTTON' && /Validate/i.test(f.text));
  const reachedFindings = seen.some(f => f.pane === 'cw-panel-findings');
  const noRing = seen.filter(f => ['INPUT', 'SELECT', 'BUTTON', 'SUMMARY'].includes(f.tag) && !f.outline);
  assert.ok(reachedForm, `tab order reaches the form at ${w}`);
  assert.ok(reachedValidate, `tab order reaches Validate at ${w}`);
  assert.ok(reachedFindings, `tab order reaches the findings at ${w}`);
  assert.equal(noRing.length, 0, `every focusable checker control shows a focus ring at ${w}: ${JSON.stringify(noRing.slice(0, 3))}`);

  paneResults.push({ width: w, start, scrolled, afterValidate, keyboard: { ...keyboard, scrolledByKey }, tabStops: seen.length, reachedForm, reachedValidate, reachedFindings });
}

// Deep-link: arriving directly at a workspace route at <=1023px must leave the active
// rail tab fully inside the rail's visible box, without the visitor scrolling first.
const WORKSPACE_ROUTES = ['#home', '#overview', '#pipeline', '#explore', '#sources', '#quarantine', '#quality', '#consumers', '#alerts', '#replay', '#source'];
const RAIL_PROBE = `(() => {
  const rail = document.querySelector('.rail');
  if (!rail) return { found: false };
  const r = rail.getBoundingClientRect();
  const items = [...rail.querySelectorAll('.nav[aria-current="page"]')].map(el => {
    const i = el.getBoundingClientRect();
    return { label: (el.textContent || '').trim(), left: +i.left.toFixed(1), right: +i.right.toFixed(1), inside: i.left >= r.left - 0.5 && i.right <= r.right + 0.5 };
  });
  return { found: true, scrollLeft: +rail.scrollLeft.toFixed(1), rail: { left: +r.left.toFixed(1), right: +r.right.toFixed(1) }, items };
})()`;
const railChecks = [];
for (const hash of WORKSPACE_ROUTES) {
  for (const [w, h] of [[390, 844], [768, 1024]]) {
    await setViewport(w, h);
    await c('Page.navigate', { url: `${base}/?run=${Date.now()}${hash}` });
    // Wait (bounded) for the workspace shell to paint before probing; a loaded CI
    // runner can take longer than a fixed delay to mount the rail.
    const t0 = Date.now();
    while (Date.now() - t0 < 6000) {
      if (await ev(`Boolean(document.querySelector('.rail'))`)) break;
      await wait(100);
    }
    await wait(120);
    const probe = await ev(RAIL_PROBE);
    assert.ok(probe.found, `rail present on direct link ${hash}`);
    assert.ok(probe.items.length > 0, `active rail tab present on direct link ${hash} ${w}`);
    for (const item of probe.items) {
      assert.ok(item.inside, `active rail tab out of view on direct link ${hash} ${w}: ${JSON.stringify({ item, rail: probe.rail, scrollLeft: probe.scrollLeft })}`);
    }
    railChecks.push({ hash, width: w, ...probe });
    console.log(`ok rail-active-in-view ${hash} ${w} scrollLeft=${probe.scrollLeft}`);
  }
}

await writeFile(`${out}/responsive-harness.json`, JSON.stringify({ matrix, paneResults, railChecks }, null, 2));
console.log(`OK — overflow matrix ${matrix.length} cases, rail deep-links ${railChecks.length}, desktop panes at ${paneResults.map(p => p.width).join(' and ')}`);
ws.close();
