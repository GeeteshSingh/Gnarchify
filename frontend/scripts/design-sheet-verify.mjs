#!/usr/bin/env node
/**
 * Theme-reality check for the contact sheets (GNAR-59). Loads two PNGs in a headless page,
 * computes each sheet's mean luminance and the share of pixels that differ by more than 8, and
 * fails if the pair is not materially different — so a "dark" sheet can never silently be a
 * copy of the light one.
 *
 *   CDP_PORT=9452 node scripts/design-sheet-verify.mjs --a ../evidence/.../contact-light-1440.png \
 *     --b ../evidence/.../contact-dark-1440.png
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : d; };
const a = path.resolve(arg('a')); const b = path.resolve(arg('b'));
const cdp = process.env.CDP_PORT || '9452';
const [ab, bb] = await Promise.all([readFile(a), readFile(b)]);
const html = `<!doctype html><html><body><script>
  const A=${JSON.stringify('data:image/png;base64,' + ab.toString('base64'))};
  const B=${JSON.stringify('data:image/png;base64,' + bb.toString('base64'))};
  window.__run = async () => {
    const load = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    const [ia, ib] = await Promise.all([load(A), load(B)]);
    const w = Math.min(ia.width, ib.width), h = Math.min(ia.height, ib.height);
    const px = img => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const da = px(ia), db = px(ib);
    let sumA = 0, sumB = 0, diff = 0, n = w * h;
    for (let i = 0; i < da.length; i += 4) {
      const la = 0.2126 * da[i] + 0.7152 * da[i+1] + 0.0722 * da[i+2];
      const lb = 0.2126 * db[i] + 0.7152 * db[i+1] + 0.0722 * db[i+2];
      sumA += la; sumB += lb;
      if (Math.abs(la - lb) > 8) diff++;
    }
    return { width: w, height: h, meanA: sumA / n, meanB: sumB / n, diffShare: diff / n };
  };
</script></body></html>`;
const htmlPath = '/tmp/g59-sheet-verify.html';
await writeFile(htmlPath, html);

const tabs = await (await fetch(`http://127.0.0.1:${cdp}/json`)).json();
const socket = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => socket.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
socket.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); socket.send(JSON.stringify({ id: n, method, params })); });
await c('Page.enable'); await c('Runtime.enable');
await c('Page.navigate', { url: `file://${htmlPath}` });
await new Promise(r => setTimeout(r, 800));
const r = await c('Runtime.evaluate', { expression: 'window.__run()', awaitPromise: true, returnByValue: true });
const res = r.result.value;
const luminanceDelta = Math.abs(res.meanA - res.meanB) / Math.max(res.meanA, res.meanB);
const pass = luminanceDelta > 0.15 || res.diffShare > 0.25;
console.log(JSON.stringify({ a, b, ...res, luminanceDelta: Number(luminanceDelta.toFixed(3)), pass }, null, 2));
socket.close();
if (!pass) { console.error('FAIL: the two sheets are not materially different themes'); process.exit(1); }
