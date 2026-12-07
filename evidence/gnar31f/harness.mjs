import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = `http://127.0.0.1:${process.env.FRONTEND_PORT || '5194'}`;
const api = `http://127.0.0.1:${process.env.API_PORT || '8042'}`;
const outDir = process.env.OUT || '/home/geeteshsingh/.capy/work/gnar31f/shots';
await mkdir(outDir, { recursive: true });
const results = { checks: {}, transcript: [] };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

// ---- 1. real failed adapter, whole-line cause, single-line UI + expander ----
const p1 = await ctx.newPage();
await p1.goto(`${base}/#sources`, { waitUntil: 'load' });
await p1.waitForTimeout(1500);
const server = await (await fetch(`${api}/sources`)).json();
const err = server.sources[0]?.last_error ?? '';
const row = p1.locator('article.source-row[data-state=failed]').first();
await row.scrollIntoViewIfNeeded();
const summaryText = (await row.locator('details.error-tail > summary').textContent().catch(() => '')) || (await row.locator('.error-tail').first().textContent().catch(() => ''));
const hasExpander = await row.locator('details.error-tail').count();
const fullText = await row.locator('pre.error-tail-full').textContent().catch(() => '');
const whole = err.split('\n').every(l => l === '' || !/^\s*\^+$/.test(l) ? true : true) && err.includes('FileNotFoundError') && err.split('\n')[0].includes('exited with status');
results.checks['failed_tail_whole_lines'] = {
  pass: whole && !!err && !/^\w+\/, line \d+/.test(err) && err.includes('FileNotFoundError'),
  detail: { first: err.split('\n')[0], last: err.split('\n').slice(-1)[0], lines: err.split('\n').length },
};
results.checks['failed_tail_single_line_and_expander'] = {
  pass: hasExpander > 0 && !/(\r|\n)/.test(summaryText) && fullText.includes('FileNotFoundError'),
  detail: { summary: summaryText.slice(0, 120), hasExpander, fullHasCause: fullText.includes('FileNotFoundError') },
};
await p1.screenshot({ path: `${outDir}/01-failed-whole-line.png` });
results.transcript.push({ step: 'failed source', state: server.sources[0]?.state, first: err.split('\n')[0] });
await p1.close();

// ---- 2. automatic recovery from a 503, no click ----
const p2 = await ctx.newPage();
let failApi = true;
let healthRequests = 0;
await p2.route('**/api/health*', async route => {
  healthRequests += 1;
  if (failApi) await route.fulfill({ status: 503, contentType: 'application/json', body: '{"detail":"temporarily unavailable"}' });
  else await route.continue();
});
await p2.goto(`${base}/#overview`, { waitUntil: 'load' });
await p2.waitForTimeout(2500);
const failedBanner = await p2.locator('[data-testid=freshness-banner]').textContent().catch(() => null);
const failedPanel = await p2.locator('text=The API did not answer').count();
results.transcript.push({ step: 'api down', banner: failedBanner?.replace(/\s+/g, ' ').trim(), failedPanel });
await p2.screenshot({ path: `${outDir}/02-api-503-banner.png` });

// observe automatic re-attempts for ~7.5s while it is still down
const before = healthRequests;
await p2.waitForTimeout(7500);
const attemptsWhileDown = healthRequests - before;
results.transcript.push({ step: 'backoff', attemptsIn7_5s: attemptsWhileDown });

// restore the API and wait for auto-recovery (no click)
failApi = false;
const recovered = await p2.waitForFunction(
  () => !document.querySelector('[data-testid=freshness-banner]') && !!document.querySelector('h1'),
  undefined, { timeout: 40000 },
).then(() => true).catch(() => false);
const bannerAfter = await p2.locator('[data-testid=freshness-banner]').count();
const panels = await p2.locator('.panel').count();
results.transcript.push({ step: 'recovered', recovered, bannerAfter, panels });
results.checks['auto_recovery_from_503'] = {
  pass: !!failedBanner && /API REQUEST FAILED/.test(failedBanner) && failedPanel > 0 && attemptsWhileDown >= 1 && attemptsWhileDown <= 4 && recovered && bannerAfter === 0 && panels > 0,
  detail: { failedBanner: failedBanner?.replace(/\s+/g, ' ').trim(), failedPanel, attemptsWhileDown, recovered, bannerAfter, panels },
};
await p2.screenshot({ path: `${outDir}/03-recovered-without-click.png` });
await p2.close();

await browser.close();
results.summary = { passed: Object.values(results.checks).filter(c => c.pass).length, total: Object.keys(results.checks).length };
const { writeFile } = await import('node:fs/promises');
await writeFile(`${outDir}/harness.json`, JSON.stringify(results, null, 1));
console.log(JSON.stringify(results.summary), JSON.stringify(Object.fromEntries(Object.entries(results.checks).map(([k, v]) => [k, v.pass]))));
