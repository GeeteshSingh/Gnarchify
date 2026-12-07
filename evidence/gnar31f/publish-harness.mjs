import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = `http://127.0.0.1:${process.env.FRONTEND_PORT || '5194'}`;
const api = `http://127.0.0.1:${process.env.API_PORT || '8042'}`;
const outDir = process.env.OUT || '/home/geeteshsingh/.capy/work/gnar31f/shots';
await mkdir(outDir, { recursive: true });
const results = { checks: {}, transcript: [] };
const component = async () => {
  const body = await (await fetch(`${api}/health/snapshot`)).json();
  return body.components.find(c => c.id === 'source:upload.csv');
};

const before = await component();
results.transcript.push({ step: 'health before', status: before.status, reason: before.check?.reason, metrics: before.metrics?.publish_batches });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

await page.goto(`${base}/#sources`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
const publishText = await page.locator('[data-testid=publish-batch]').first().textContent().catch(() => null);
results.checks['source_row_names_batch'] = {
  pass: !!publishText && /b{3,}/.test(publishText.replace(/\s/g, '')) && /publish/i.test(publishText) && /acknowledged 3 of 10/.test(publishText),
  detail: publishText?.replace(/\s+/g, ' ').trim().slice(0, 240),
};
const hasRecovery = await page.locator('[data-testid=publish-batch] button', { hasText: 'Abandon publish' }).count();
results.checks['recovery_action_present'] = { pass: hasRecovery > 0, detail: { hasRecovery } };
await page.screenshot({ path: `${outDir}/04-source-stalled-publish.png` });

await page.goto(`${base}/#pipeline`, { waitUntil: 'load' });
await page.waitForTimeout(1500);
const pipelineText = await page.locator('[data-testid=pipeline-publish]').first().textContent().catch(() => null);
results.checks['pipeline_names_batch'] = {
  pass: (before.status === 'amber' || before.status === 'fail') && /bbbbbbbbbbbb/.test(before.check?.reason ?? '') && /publish/i.test(pipelineText ?? '') && /^batch metadata readable$/.test(before.check?.reason ?? '') === false,
  detail: { healthStatus: before.status, healthReason: before.check?.reason, ui: pipelineText?.replace(/\s+/g, ' ').trim().slice(0, 240) },
};
await page.screenshot({ path: `${outDir}/05-pipeline-named-publish.png` });

// recover via the UI action
await page.goto(`${base}/#sources`, { waitUntil: 'load' });
await page.waitForTimeout(1200);
await page.locator('[data-testid=publish-batch] button', { hasText: 'Abandon publish' }).first().click();
await page.waitForTimeout(2500);
const after = await component();
const stillShown = await page.locator('[data-testid=publish-batch]').count();
results.transcript.push({ step: 'health after abandon', status: after.status, reason: after.check?.reason, unresolved: after.metrics?.unresolved, uncertain: after.metrics?.uncertain_runs });
results.checks['recovery_clears_amber'] = {
  pass: after.status === 'green' && after.metrics?.unresolved === 0 && after.metrics?.uncertain_runs === 0 && stillShown === 0,
  detail: { status: after.status, unresolved: after.metrics?.unresolved, uncertain: after.metrics?.uncertain_runs, warningStillShown: stillShown },
};
await page.screenshot({ path: `${outDir}/06-publish-recovered.png` });

await browser.close();
results.summary = { passed: Object.values(results.checks).filter(c => c.pass).length, total: Object.keys(results.checks).length };
const { writeFile } = await import('node:fs/promises');
await writeFile(`${outDir}/publish-harness.json`, JSON.stringify(results, null, 1));
console.log(JSON.stringify(results.summary), JSON.stringify(Object.fromEntries(Object.entries(results.checks).map(([k, v]) => [k, v.pass]))));
