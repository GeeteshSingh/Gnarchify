#!/usr/bin/env node
/**
 * Browser harness for the Data Explorer. Drives a real Chrome over CDP against a live frontend and
 * a live API backed by ingested rows. Asserts that the table matches the server, that paging is
 * stable across pages, and that the exported CSV row count equals the reported count. Saves the
 * evidence screenshots it is asked for.
 *
 *   node scripts/explorer.browser.mjs --cdp http://127.0.0.1:9222 --app http://127.0.0.1:5173 --out ../evidence
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, token, index, all) => {
  if (token.startsWith('--')) pairs.push([token.slice(2), all[index + 1]]);
  return pairs;
}, []));
const CDP = args.cdp ?? 'http://127.0.0.1:9222';
const APP = args.app ?? 'http://127.0.0.1:5173';
const OUT = args.out ?? '../evidence';

const created = await (await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
const target = created;
await new Promise(resolve => setTimeout(resolve, 250));
const ws = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 1;
const pending = new Map();
ws.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    message.error ? reject(new Error(message.error.message)) : resolve(message.result);
  }
};
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ' ' + JSON.stringify(result.exceptionDetails.exception?.description ?? ''));
  return result.result.value;
};
const waitFor = async (expression, timeout = 15000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await new Promise(r => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for: ${expression}`);
};
const shot = async name => {
  await new Promise(r => setTimeout(r, 350));
  const state = await evaluate(`({theme: document.documentElement.dataset.theme ?? 'system', tier: document.querySelector('.seg button.active')?.textContent.trim()})`);
  console.log(name, JSON.stringify(state));
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(OUT, name), Buffer.from(data, 'base64'));
};

const layoutChecks = async expected => {
  const info = await evaluate(`(() => {
    const inputs = Array.from(document.querySelectorAll('.explore-filters input[type=datetime-local]'));
    const controls = Array.from(document.querySelectorAll('.explore-filters .control')).map(c => c.getBoundingClientRect());
    return {
      heights: inputs.map(i => i.getBoundingClientRect().height),
      tops: controls.map(r => Math.round(r.top)),
      widths: controls.map(r => Math.round(r.width)),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      view: window.innerWidth,
    };
  })()`);
  if (info.heights.length !== 2) throw new Error('expected two date inputs');
  for (const height of info.heights) {
    if (height < 30 || height > 48) throw new Error(`date input height ${height} outside 30-48 at ${info.view}px`);
  }
  if (expected === 'row' && new Set(info.tops).size !== 1) throw new Error(`filter controls not on one row at ${info.view}px: ${info.tops}`);
  if (expected === 'stacked' && new Set(info.tops).size !== info.tops.length) throw new Error(`filter controls not stacked at ${info.view}px: ${info.tops}`);
  if (info.overflow > 1) throw new Error(`horizontal document overflow ${info.overflow}px at ${info.view}px`);
  return info;
};

const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', {
  width, height, deviceScaleFactor: 1, mobile: width < 600,
});
const theme = async value => {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  await evaluate(`document.documentElement.removeAttribute('data-theme')`);
};

await send('Page.enable');
await send('Runtime.enable');
await viewport(1440, 900);
await theme('light');
await send('Page.navigate', { url: `${APP}/#explore` });
await waitFor(`document.querySelector('.explore-table tbody tr, .state-note')`);
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);

const server = await evaluate(`fetch('/api/explore/bronze?limit=50', {headers:{Accept:'application/json'}}).then(r => r.json())`);
const domRows = await evaluate(`document.querySelectorAll('.explore-table tbody tr').length`);
if (domRows !== Math.min(50, server.total)) throw new Error(`table rows ${domRows} != server ${server.total}`);
const bodyText = await evaluate(`document.body.innerText`);
if (!bodyText.includes(server.total.toLocaleString())) throw new Error('reported total not shown');

// Collect every page through the UI and verify no duplicate or skipped rows.
const seen = [];
let pages = 0;
while (true) {
  const ids = await evaluate(`Array.from(document.querySelectorAll('.explore-table tbody th')).map(c => c.textContent)`);
  seen.push(...ids);
  pages += 1;
  const disabled = await evaluate(`document.querySelectorAll('.pager .action')[1].disabled`);
  if (disabled) break;
  await evaluate(`document.querySelectorAll('.pager .action')[1].click()`);
  await new Promise(r => setTimeout(r, 300));
  await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
  if (pages > 30) throw new Error('pagination did not terminate');
}
if (seen.length !== server.total) throw new Error(`paged rows ${seen.length} != server total ${server.total}`);
if (new Set(seen).size !== seen.length) throw new Error('duplicate rows across pages');

const exported = await evaluate(`fetch('/api/explore/bronze/export.csv?limit=5000').then(r => Promise.all([r.headers.get('X-Livelens-Rows'), r.headers.get('X-Livelens-Truncated'), r.text()])).then(([rows, trunc, text]) => ({rows: Number(rows), trunc, count: text.trim().split(/\\r?\\n/).length - 1}))`);
if (exported.count !== server.total || exported.rows !== server.total || exported.trunc !== 'false') {
  throw new Error(`export mismatch ${JSON.stringify(exported)} vs ${server.total}`);
}

// Populated screenshots for each tier, light and dark, desktop and mobile.
await send('Page.navigate', { url: `${APP}/#explore` });
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
const desktopLayout = await layoutChecks('row');
await shot('explorer_bronze_light_1440.png');
await evaluate(`document.querySelector('.schema-table').scrollIntoView({block:'start'})`);
await new Promise(r => setTimeout(r, 200));
await shot('explorer_schema_light_1440.png');
await evaluate(`document.querySelectorAll('.seg button')[1].click()`);
await new Promise(r => setTimeout(r, 400));
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
await evaluate(`window.scrollTo(0,0)`);
await shot('explorer_silver_light_1440.png');
await evaluate(`document.querySelectorAll('.seg button')[2].click()`);
await new Promise(r => setTimeout(r, 400));
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
await shot('explorer_gold_light_1440.png');

await evaluate(`document.querySelectorAll('.seg button')[0].click()`);
await new Promise(r => setTimeout(r, 300));
await theme('dark');
await new Promise(r => setTimeout(r, 300));
await shot('explorer_bronze_dark_1440.png');
await evaluate(`document.querySelectorAll('.seg button')[2].click()`);
await new Promise(r => setTimeout(r, 400));
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
await shot('explorer_gold_dark_1440.png');

await viewport(390, 844);
await theme('light');
await new Promise(r => setTimeout(r, 300));
await evaluate(`document.querySelectorAll('.seg button')[0].click()`);
await new Promise(r => setTimeout(r, 300));
await waitFor(`document.querySelectorAll('.explore-table tbody tr').length > 0`);
const mobileLayout = await layoutChecks('stacked');
await shot('explorer_bronze_light_390.png');
await theme('dark');
await new Promise(r => setTimeout(r, 300));
await shot('explorer_bronze_dark_390.png');

await evaluate(`fetch('/api/explore/gold/export.csv?limit=5000').then(r => r.text())`).then(text => writeFileSync(join(OUT, 'explorer_gold_export.csv'), text));

console.log(JSON.stringify({ total: server.total, pages, exported, desktopLayout, mobileLayout, screenshots: 7 }, null, 2));
ws.close();
