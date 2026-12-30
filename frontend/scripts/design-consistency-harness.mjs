#!/usr/bin/env node
/**
 * Design-consistency harness (GNAR-59). Runs against the built bundle served by `vite preview`
 * with headless Chrome, exactly like the other gate harnesses. It asserts that the shared
 * primitives render identically across routes, that badges never collide, that the replay
 * tooltip stays above its banner, and that the sidebar paints its whole column.
 *
 *   LIVELENS_FRONTEND_PORT=5277 CDP_PORT=9447 node scripts/design-consistency-harness.mjs
 *
 * Writes design-consistency.json next to SCREENSHOT_DIR when set.
 */
import { writeFile } from 'node:fs/promises';

const port = process.env.LIVELENS_FRONTEND_PORT || '5277';
const cdp = process.env.CDP_PORT || process.env.CHROME_DEVTOOLS || '9447';
const base = `http://127.0.0.1:${port}`;
const outDir = process.env.SCREENSHOT_DIR || '/tmp';

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => socket.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
socket.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
});
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); });
const ev = async expression => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const setViewport = (w, h) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
const setTheme = t => c('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: t }] });
const goto = async (hash, theme) => {
  await c('Page.navigate', { url: `${base}/${hash}` });
  await wait(1200);
  await setTheme(theme);
  await wait(250);
};

await c('Page.enable'); await c('Runtime.enable');

const ROUTES = { playground: '#playground', checker: '#playground/architecture', replay: '#replay', pipeline: '#pipeline', quality: '#quality' };
const failures = [];
const asserts = [];
const ok = (cond, label, detail) => { asserts.push({ label, pass: !!cond, detail }); if (!cond) failures.push(label + (detail ? ` — ${detail}` : '')); };

const box = `el => el ? (b => ({x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),bottom:Math.round(b.bottom)}))(el.getBoundingClientRect()) : null`;

// ---- 1. Bounding-box parity across routes at 1440x900 and 390x844, both themes ----
const measure = async () => ev(`(() => {
  const q = s => document.querySelector(s);
  const bx = ${box};
  const cs = e => e ? getComputedStyle(e) : null;
  const btn = [...document.querySelectorAll('button, a.button, a.action')].find(b => /button|action/.test(b.className));
  const panel = q('.panel, .pg-visual, .cw-col');
  const iconBtn = q('.icon-button');
  return {
    header: bx(q('.public-bar') || q('.topbar')),
    logo: bx(q('.brand .logo svg')),
    headerPaddingLeft: cs(q('.public-bar') || q('.topbar'))?.paddingLeft,
    button: bx(btn), buttonHeight: btn ? Math.round(btn.getBoundingClientRect().height) : null,
    iconButton: bx(iconBtn),
    panelPadding: panel ? cs(panel).padding : null,
    titleFont: cs(q('h1.page-title, .page-heading .page-title, .pg-head h1, main h1'))?.fontSize,
    titleLine: cs(q('h1.page-title, .page-heading .page-title, .pg-head h1, main h1'))?.lineHeight,
    gutter: q('main, .pg, .checker-workspace, .landing') ? cs(q('main, .pg, .checker-workspace, .landing')).paddingLeft : null,
  };
})()`);

const parity = {};
for (const theme of ['light', 'dark']) {
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await setViewport(w, h);
    const seen = {};
    for (const [name, hash] of Object.entries(ROUTES)) { await goto(hash, theme); seen[name] = await measure(); }
    parity[`${theme}-${w}`] = seen;
    const appRoutes = ['playground', 'checker', 'replay', 'pipeline', 'quality'];
    const ref = seen.playground;
    ok(appRoutes.every(r => seen[r].header.h === ref.header.h),
      `${theme} ${w}: header height identical across routes`, JSON.stringify(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.header?.h]))));
    ok(appRoutes.every(r => seen[r].logo.w === ref.logo.w && seen[r].logo.h === ref.logo.h),
      `${theme} ${w}: logo box identical across routes`);
    ok(appRoutes.every(r => Math.abs(seen[r].titleFont === ref.titleFont ? 0 : 1) === 0), `${theme} ${w}: page-title font identical on app routes`, JSON.stringify(Object.fromEntries(appRoutes.map(r => [r, seen[r].titleFont]))));
    ok(appRoutes.every(r => seen[r].buttonHeight === ref.buttonHeight), `${theme} ${w}: primary/secondary button height identical`, JSON.stringify(Object.fromEntries(appRoutes.map(r => [r, seen[r].buttonHeight]))));
    ok(appRoutes.every(r => seen[r].iconButton.w === ref.iconButton.w && seen[r].iconButton.h === ref.iconButton.h), `${theme} ${w}: icon button size identical`);
    ok(appRoutes.every(r => seen[r].gutter === ref.gutter), `${theme} ${w}: content gutter identical`, JSON.stringify(Object.fromEntries(appRoutes.map(r => [r, seen[r].gutter]))));
    const paddings = Object.values(seen).map(v => v.panelPadding).filter(Boolean);
    ok(new Set(paddings).size <= 1, `${theme} ${w}: panel inner padding identical across routes`, JSON.stringify(paddings));
  }
}

// ---- 2. EVENT / DEGRADED collision across widths, themes and states ----
const collision = [];
for (const theme of ['light', 'dark']) {
  for (const [w, h] of [[390, 844], [768, 900], [1363, 900], [1440, 900]]) {
    await setViewport(w, h);
    await goto('', theme);
    const res = await ev(`(async () => {
      const btn = t => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === t);
      let guard = 0;
      while (document.querySelector('.stage[data-stage="clean"]')?.getAttribute('data-stage-state') !== 'active' && guard++ < 10) { btn('Step')?.click(); await new Promise(r=>setTimeout(r,40)); }
      btn('Degrade Clean')?.click();
      await new Promise(r=>setTimeout(r,260));
      const e = document.querySelector('.stage[data-stage="clean"] .stage-event');
      const f = document.querySelector('.stage[data-stage="clean"] .stage-flag');
      const b = el => el ? el.getBoundingClientRect() : null;
      const a = b(e), d = b(f);
      const intersects = a && d ? !(a.right <= d.left || d.right <= a.left || a.bottom <= d.top || d.bottom <= a.top) : false;
      return { present: !!(e && f), intersects };
    })()`);
    collision.push({ theme, width: w, ...res });
    ok(res.present && !res.intersects, `${theme} ${w}: EVENT and DEGRADED never intersect`, JSON.stringify(res));
  }
}

// ---- 2b. Every mode tooltip is fully inside the viewport and hit-tests to itself ----
const tooltips = [];
for (const theme of ['light', 'dark']) {
  for (const [w, h] of [[390, 844], [768, 900], [1363, 900], [1440, 900]]) {
    await setViewport(w, h);
    for (const [name, hash] of Object.entries(ROUTES)) {
      await goto(hash, theme);
      const res = await ev(`(() => {
        const iw = document.documentElement.clientWidth, ih = document.documentElement.clientHeight;
        const out = [];
        for (const chip of document.querySelectorAll('.mode')) {
          const tip = chip.querySelector('.mode-explain');
          if (!tip) continue;
          chip.focus();
          const r = tip.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const at = document.elementFromPoint(cx, cy);
          out.push({
            label: chip.querySelector('.mode-label')?.textContent || '',
            left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(1), bottom: +r.bottom.toFixed(1),
            inside: r.left >= -0.5 && r.right <= iw + 0.5 && r.top >= -0.5 && r.bottom <= ih + 0.5,
            hitsSelf: !!at && (tip === at || tip.contains(at)),
            iw, ih,
          });
        }
        return out;
      })()`);
      for (const t of res) {
        tooltips.push({ theme, width: w, route: name || 'landing', ...t });
        ok(t.inside, `${theme} ${w} ${name || 'landing'}: ${t.label} tooltip fully inside the viewport`, JSON.stringify({ left: t.left, right: t.right, top: t.top, bottom: t.bottom, iw: t.iw, ih: t.ih }));
        ok(t.hitsSelf, `${theme} ${w} ${name || 'landing'}: ${t.label} tooltip hit-tests to itself`, JSON.stringify({ left: t.left, right: t.right }));
      }
    }
  }
}

// ---- 3. Replay tooltip/header above the recording banner ----
await setViewport(1440, 900);
await goto('#replay', 'light');
const replay = await ev(`(async () => {
  window.scrollTo(0, 320); await new Promise(r=>setTimeout(r,200));
  const chip = document.querySelector('.topbar .mode');
  const r = chip.getBoundingClientRect();
  const at = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
  const bar = document.querySelector('.replaybar');
  const barTop = bar.getBoundingClientRect().top;
  return { chipCoveredByBanner: /replaybar/.test(at?.className || ''), chipVisible: !!at && chip.contains(at), barTop: Math.round(barTop), headerBottom: Math.round((document.querySelector('.topbar')).getBoundingClientRect().bottom) };
})()`);
ok(!replay.chipCoveredByBanner && replay.chipVisible, 'replay: header chip is not covered by the recording banner', JSON.stringify(replay));
ok(replay.barTop >= replay.headerBottom - 1, 'replay: banner sits below the sticky header', JSON.stringify(replay));

// ---- 4. Sidebar paints the full content column ----
const sidebar = [];
for (const hash of ['#pipeline', '#quality', '#replay']) {
  await goto(hash, 'light');
  const s = await ev(`(() => {
    const layout = document.querySelector('.layout');
    const rail = document.querySelector('.rail');
    const lb = layout?.getBoundingClientRect();
    const rb = rail?.getBoundingClientRect();
    const bg = layout ? getComputedStyle(layout).backgroundImage : 'none';
    return { layoutBottom: Math.round(lb?.bottom || 0), railBottom: Math.round(rb?.bottom || 0), painted: bg !== 'none' };
  })()`);
  sidebar.push({ hash, ...s });
  ok(s.painted && s.layoutBottom >= s.railBottom, `sidebar paints the full column on ${hash}`, JSON.stringify(s));
}

// ---- 5. Every referenced or conventionally-probed asset resolves on the built bundle ----
const assets = [
  ['/favicon.ico', /image\/(x-icon|vnd\.microsoft\.icon)/],
  ['/favicon.svg', /image\/svg\+xml/],
  ['/icon-192.png', /image\/png/],
  ['/icon-512.png', /image\/png/],
  ['/og-image.png', /image\/png/],
  ['/site.webmanifest', /application\/manifest\+json/],
  ['/robots.txt', /text\/plain/],
];
const assetRows = [];
for (const [path, type] of assets) {
  const res = await fetch(base + path);
  const ct = res.headers.get('content-type') || '';
  assetRows.push({ path, status: res.status, contentType: ct });
  ok(res.status === 200, `asset ${path} returns 200`, `status ${res.status}`);
  ok(type.test(ct), `asset ${path} has a sensible content type`, ct);
}

const html = await (await fetch(base + '/')).text();
const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || '';
const ogUrl = html.match(/<meta property="og:url" content="([^"]+)"/)?.[1] || '';
ok(!!ogImage && !!ogUrl && new URL(ogImage).origin === new URL(ogUrl).origin, 'og:image is absolute and on the canonical origin', `${ogUrl} / ${ogImage}`);
const ogRes = await fetch(base + new URL(ogImage).pathname);
const ogBytes = Buffer.from(await ogRes.arrayBuffer());
const ogDims = ogBytes.length > 24 && ogBytes.toString('latin1', 1, 4) === 'PNG' ? { w: ogBytes.readUInt32BE(16), h: ogBytes.readUInt32BE(20) } : null;
ok(ogRes.status === 200 && ogDims?.w === 1200 && ogDims?.h === 630, 'og:image resolves at its absolute path and is 1200x630', JSON.stringify({ status: ogRes.status, dims: ogDims }));

await socket.close();
const report = { generatedAt: new Date().toISOString(), base, assertions: asserts, failures, parity, collision, tooltips, replay, sidebar, assets: assetRows };
await writeFile(`${outDir}/design-consistency.json`, JSON.stringify(report, null, 2));
for (const a of asserts) console.log(`${a.pass ? 'PASS' : 'FAIL'}  ${a.label}${a.pass ? '' : `  ${a.detail || ''}`}`);
console.log(`\n${asserts.filter(a => a.pass).length}/${asserts.length} assertions passed`);
if (failures.length) { console.log('FAILURES:\n' + failures.join('\n')); process.exit(1); }
console.log('design consistency: PASS');
