import { chromium } from 'playwright';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const base = `http://127.0.0.1:${process.env.FRONTEND_PORT || '5193'}`;
const api = `http://127.0.0.1:${process.env.API_PORT || '8041'}`;
const outDir = process.env.OUT || '/home/geeteshsingh/.capy/work/gnar31/shots';
await mkdir(outDir, { recursive: true });
const axe = await readFile('/home/geeteshsingh/.capy/work/wt-GNAR-31/frontend/node_modules/axe-core/axe.min.js', 'utf8');

const PROBE = `(() => {
  const parse = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const channel = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = rgb => 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  const background = el => { for (let n = el; n; n = n.parentElement) { const parts = parse(getComputedStyle(n).backgroundColor); if (parts.length >= 3 && (parts[3] === undefined || parts[3] > 0.95)) return parts.slice(0,3); } return [255,255,255]; };
  const failures = []; let measured = 0; let min = 99;
  for (const el of document.querySelectorAll('body *')) {
    if (!el.childNodes.length) continue;
    const text = Array.from(el.childNodes).filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent).join(' ').trim();
    if (!text) continue;
    if (['title','desc','style','script','option'].includes(el.tagName.toLowerCase())) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
    const size = parseFloat(style.fontSize); const weight = Number(style.fontWeight) || 400; const large = size >= 24 || (size >= 18.66 && weight >= 700);
    let fg = parse(style.color).slice(0,3); if (el.ownerSVGElement) { const fill = style.fill; if (fill && fill !== 'none') fg = parse(fill).slice(0,3); }
    const bg = background(el); const l1 = lum(fg), l2 = lum(bg); const ratio = (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05); measured++; min = Math.min(min, ratio);
    if (ratio < (large ? 3 : 4.5)) failures.push({ text: text.slice(0,40), ratio: Number(ratio.toFixed(2)) });
  }
  return { failures, measured, min: measured ? Number(min.toFixed(2)) : null };
})()`;

const results = { base, api, checks: {}, shots: [], axeContrast: [] };
const ok = (name, pass, detail) => { results.checks[name] = { pass, detail }; if (!pass) console.log('FAIL', name, detail); };

const browser = await chromium.launch({ args: ['--force-device-scale-factor=1'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

const gotoRoute = async (route) => { await page.goto(`${base}/#${route}`, { waitUntil: 'load' }); await page.waitForTimeout(1200); };
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: false }); results.shots.push(`${outDir}/${name}.png`); };

// ---- 2. stale wording with healthy polls (fast-forward the clock) ----
const clockPage = await ctx.newPage();
await clockPage.clock.install();
await clockPage.goto(`${base}/#overview`, { waitUntil: 'load' });
await clockPage.waitForTimeout(1500);
await clockPage.clock.fastForward(66_000);
await clockPage.waitForTimeout(400);
const banner = await clockPage.locator('[data-testid=freshness-banner]').textContent().catch(() => null);
const staleHonest = !!banner && /has not refreshed since/.test(banner) && !/has not answered/.test(banner) && !/unreachable/.test(banner);
ok('stale_wording_truthful', staleHonest, { banner: banner?.replace(/\s+/g,' ').trim() ?? null });
if (banner) await clockPage.screenshot({ path: `${outDir}/05-stale-wording.png` });
await clockPage.close();

// ---- 1. computed label equals the API value ----
await gotoRoute('sources');
await page.waitForSelector('[data-testid=override-computed]', { timeout: 15000 }).catch(() => {});
const classification = await (await fetch(`${api}/classification?source=wikimedia.recentchange`)).json();
const caption = await page.locator('[data-testid=override-computed]').first().textContent().catch(() => null);
const captionWhy = await page.locator('[data-testid=override-computed-caption]').first().textContent().catch(() => null);
ok('computed_label_matches_api',
  caption?.trim() === classification.computed_label,
  { ui: caption?.trim(), api: classification.computed_label, override_label: classification.label, caption_why: captionWhy });
await shot('01-sources-computed-label');

// ---- 3. action sets per state ----
const actionSets = await page.evaluate(() => [...document.querySelectorAll('article.source-row')].map(row => ({
  state: row.getAttribute('data-state'),
  actions: [...row.querySelectorAll('[data-action]')].map(b => b.getAttribute('data-action')),
})));
const VALID = {
  inactive: ['validate','preview','start','edit','remove'],
  failed: ['validate','preview','start','edit','remove'],
  paused: ['validate','preview','resume','disconnect','edit','remove'],
  connecting: ['validate','preview','disconnect','edit','remove'],
  running: ['validate','preview','pause','disconnect','edit','remove'],
  unknown: ['validate','preview','start','edit','remove'],
};
let actionsOk = actionSets.length > 0;
const actionDetail = [];
for (const set of actionSets) {
  const expected = VALID[set.state] ?? [];
  const subset = set.actions.every(a => expected.includes(a)) || expected.every(a => set.actions.includes(a));
  const noConnect = !set.actions.includes('connect');
  actionDetail.push({ state: set.state, actions: set.actions, expected, subset, noConnect });
  if (!expected.every(a => set.actions.includes(a)) || !noConnect || set.actions.includes('connect')) actionsOk = false;
}
ok('only_valid_actions_visible', actionsOk, actionDetail);
await shot('02-sources-action-sets');

// ---- 5. real failure surfaces bounded stderr tail ----
const sources = await (await fetch(`${api}/sources`)).json();
const failed = sources.sources.find(s => s.state === 'failed');
ok('real_failure_tail',
  !!failed && failed.last_error.includes('exited with status') && failed.last_error.includes('FileNotFoundError') && failed.last_error.length <= 500,
  failed ? { state: failed.state, len: failed.last_error.length, head: failed.last_error.slice(0, 120) } : 'no failed source');
const failedRow = page.locator('article.source-row[data-state=failed]').first();
if (await failedRow.count()) { await failedRow.scrollIntoViewIfNeeded(); await shot('03-failed-source-real-cause'); }

// ---- 6. updated_at moved across a transition ----
const usgs = sources.sources.find(s => s.kind === 'usgs.earthquake.summary');
ok('updated_at_moves', !!usgs && usgs.updated_at !== usgs.created_at,
  usgs ? { created: usgs.created_at, updated: usgs.updated_at } : 'no usgs source');

// ---- 4. lag present or explicitly unavailable ----
await gotoRoute('pipeline');
const ingest = await (await fetch(`${api}/ingest/state`)).json();
const lagMetric = await page.locator('[data-testid=projection-lag]').textContent().catch(() => null);
const lagHonest = ingest.projection && (ingest.projection.measured === true ? typeof ingest.projection.messages === 'number' : (ingest.projection.messages === null && !!ingest.projection.reason));
ok('lag_measured_or_reason', !!lagHonest, { projection: ingest.projection, ui: lagMetric?.replace(/\s+/g,' ').trim() });
await shot('04-pipeline-lag');

// ---- 7. back/forward across all six screens incl replay ----
const screens = [
  ['overview', 'Activity overview'],
  ['pipeline', 'Pipeline health'],
  ['explore', 'Data explorer'],
  ['sources', 'Source inspector'],
  ['alerts', 'Alerts'],
  ['replay', 'Recorded pipeline run'],
];
// Direct hash navigation must land on every screen, including replay.
const navLog = [];
let navOk = true;
const fresh = await ctx.newPage();
for (const [hash, h1] of screens) {
  await fresh.goto(`${base}/#${hash}`, { waitUntil: 'load' });
  await fresh.waitForTimeout(700);
  const got = await fresh.locator('h1').first().textContent();
  navLog.push({ direct: hash, want: h1, got });
  if (!got?.includes(h1)) navOk = false;
}
await fresh.close();
// Back/forward over a real history stack built by hash navigation.
await page.goto(`${base}/#overview`, { waitUntil: 'load' });
await page.waitForTimeout(800);
for (const [hash, h1] of screens.slice(1)) {
  await page.evaluate(h => { location.hash = h; }, hash);
  await page.waitForTimeout(600);
  const got = await page.locator('h1').first().textContent();
  navLog.push({ forward: hash, want: h1, got });
  if (!got?.includes(h1)) navOk = false;
}
for (let i = screens.length - 2; i >= 0; i--) {
  await page.goBack();
  await page.waitForTimeout(600);
  const got = await page.locator('h1').first().textContent();
  navLog.push({ back: screens[i][0], want: screens[i][1], got });
  if (!got?.includes(screens[i][1])) { navOk = false; break; }
}
await page.goForward();
await page.waitForTimeout(700);
const again = await page.locator('h1').first().textContent();
navLog.push({ forward_again: again });
ok('back_forward_six_screens', navOk && again?.includes('Pipeline health'), navLog);

// ---- 8. axe + painted contrast in both themes, all six screens ----
for (const theme of ['light', 'dark']) {
  const p = await ctx.newPage();
  for (const [hash, h1] of screens) {
    await p.goto(`${base}/#${hash}`, { waitUntil: 'load' });
    await p.evaluate(t => localStorage.setItem('livelens.theme', t), theme);
    await p.reload({ waitUntil: 'load' });
    await p.waitForTimeout(1200);
    const got = await p.locator('h1').first().textContent().catch(() => '');
    if (!got?.includes(h1)) { results.axeContrast.push({ theme, route: hash, error: `h1 missed: ${got}` }); continue; }
    const contrast = await p.evaluate(PROBE);
    await p.addScriptTag({ content: axe });
    const audit = await p.evaluate(async () => {
      const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa'] } });
      return { violations: r.violations.map(v => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })), incomplete: r.incomplete.map(v => v.id) };
    });
    results.axeContrast.push({ theme, route: hash, paintMin: contrast.min, contrastFailures: contrast.failures.length, contrastSamples: contrast.failures.slice(0, 5), axeViolations: audit.violations, axeIncompleteColorContrast: audit.incomplete.includes('color-contrast') });
  }
  await p.close();
}
const axeCases = results.axeContrast.filter(c => (c.axeViolations?.length ?? 0) > 0 || c.contrastFailures > 0 || c.error);
ok('axe_and_contrast_both_themes', axeCases.length === 0, axeCases);

await browser.close();
results.summary = { passed: Object.values(results.checks).filter(c => c.pass).length, total: Object.keys(results.checks).length };
await writeFile(`${outDir}/harness.json`, JSON.stringify(results, null, 1));
console.log(JSON.stringify(results.summary), JSON.stringify(Object.fromEntries(Object.entries(results.checks).map(([k, v]) => [k, v.pass]))));
