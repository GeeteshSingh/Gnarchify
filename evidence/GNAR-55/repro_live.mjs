import { writeFile } from 'node:fs/promises';
const base = process.env.URL || 'https://livelens.pages.dev';
const cdp = process.env.CHROME_DEVTOOLS || '9611';
const out = process.env.OUT || '/tmp';
const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expression, awaitPromise = false) => { const r = await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval failed'); return r.result.value; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async name => { const { data } = await c('Page.captureScreenshot', { format: 'png' }); await writeFile(`${out}/${name}.png`, Buffer.from(data, 'base64')); };
await c('Page.enable'); await c('Runtime.enable');

// ARCH-007 passing path
await c('Page.navigate', { url: `${base}/?run=${Date.now()}#playground/architecture` });
await wait(1800);
await ev(`document.documentElement.dataset.theme='light'`);
await wait(150);
const clickStarter = label => ev(`(() => { const s=[...document.querySelectorAll('button.starter')].find(b=>b.textContent.includes(${JSON.stringify(label)})); s.click(); return true; })()`);
const setSelect = (labelText, value) => ev(`(() => { const lab=[...document.querySelectorAll('label.field-label')].find(l=>l.textContent.trim().startsWith(${JSON.stringify(labelText)})); const sel=lab.querySelector('select'); sel.value=${JSON.stringify(value)}; sel.dispatchEvent(new Event('change',{bubbles:true})); return sel.value; })()`);
const validate = () => ev(`(() => { document.querySelector('form.checker-form button[type=submit]').click(); return true; })()`);
await clickStarter('Kafka and Spark'); await wait(200);
await setSelect('Workload', 'bounded_batch'); await setSelect('Buffering strategy', 'file'); await validate(); await wait(200);
const arch007 = await ev(`(() => {
  const d=[...document.querySelectorAll('details.finding')].find(x=>x.dataset.rule==='ARCH-007');
  d.open=true;
  const summary = d.querySelector('summary').textContent.replace(/\\s+/g,' ').trim();
  const outcome = d.querySelector('.finding-outcome')?.textContent.replace(/\\s+/g,' ').trim() ?? null;
  const passedList = [...document.querySelectorAll('.result-col:first-child ul.bullets li')].map(li=>li.textContent.trim());
  return { status: d.dataset.status, summary, outcome, passedList };
})()`);
await shot('live-arch007-passing-1440');
console.log('ARCH007', JSON.stringify(arch007, null, 2));

// Playground reconciliation + zero pending
await c('Page.navigate', { url: `${base}/?run=${Date.now()}#playground` });
await wait(1800);
const readStep = async () => ev(`(() => {
  const r=document.querySelector('[data-testid="reconciliation"]');
  const scope=document.querySelector('[data-testid="counter-scope-note"]');
  const why=[...document.querySelectorAll('.pg-facts dd')].map(x=>x.textContent.replace(/\\s+/g,' ').trim());
  return { stepTitle: document.querySelector('.pg-step-title')?.textContent.replace(/\\s+/g,' ').trim(), pending: r?.dataset.pending, recon: r?.textContent.replace(/\\s+/g,' ').trim(), why, bodyMentionsPending: /\\bpending\\b/i.test(document.querySelector('.pg-detail')?.textContent || '') };
})()`);
const step0 = await readStep();
await shot('live-playground-quarantine-step0');
// advance through quarantine scenario: pick scenario via hash
await c('Page.navigate', { url: `${base}/?run=${Date.now()}#playground?scenario=quarantine` });
await wait(1800);
// step to index 2 (second batch, pending>0)
const range = await ev(`(() => { const r=document.querySelector('input[data-control="scrub"]'); return {max:r.max,value:r.value}; })()`);
await ev(`(() => { const r=document.querySelector('input[data-control="scrub"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(r,'2'); r.dispatchEvent(new Event('change',{bubbles:true})); return r.value; })()`);
await wait(300);
const step2 = await readStep();
await shot('live-playground-quarantine-step2');
await ev(`(() => { const r=document.querySelector('input[data-control="scrub"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(r,'3'); r.dispatchEvent(new Event('change',{bubbles:true})); return r.value; })()`);
await wait(300);
const step3 = await readStep();
await shot('live-playground-quarantine-step3');
console.log('PLAYGROUND', JSON.stringify({ range, step0, step2, step3 }, null, 2));
ws.close();
