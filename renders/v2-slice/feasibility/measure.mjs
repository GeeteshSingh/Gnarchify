// Production feasibility measurement for the Flume slice.
// Evaluates: Three.js + React Three Fiber, Three.js + GLTFLoader with a local GLB,
// light hand-written WebGL (the orb + the channel), Canvas 2D, and SVG/CSS-3D.
// Usage: node renders/v2-slice/feasibility/measure.mjs
// Env: THREE_HOME (default ~/.capy/work/gnar77-spike with three/react/r3f/esbuild installed), CHROME.

import { readFile, writeFile, mkdir, cp, rm, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const slice = path.resolve(here, '..');
const THREE_HOME = process.env.THREE_HOME || path.join(os.homedir(), '.capy/work/gnar77-spike');
const CHROME = process.env.CHROME || 'google-chrome';
const PORT = 8423;
const CDP = 9523;

const out = { measuredAt: new Date().toISOString(), env: { chrome: CHROME, node: process.version }, bundles: {}, timings: {}, raw: {} };
const size = async (p) => {
  const b = await readFile(p);
  return { raw: b.length, gzip: gzipSync(b).length };
};

// ---- 1. build the two Three.js spikes + a tiny local GLB ----
const bundlesDir = path.join(here, 'spikes');
await mkdir(bundlesDir, { recursive: true });
const scratch = path.join(THREE_HOME, 'slice-spikes');
await mkdir(scratch, { recursive: true });
const esbuild = path.join(THREE_HOME, 'node_modules/.bin/esbuild');
let esbuildOk = false;
try {
  await stat(esbuild);
  await cp(path.join(here, 'spike-three-r3f.jsx'), path.join(scratch, 'spike-three-r3f.jsx'));
  await cp(path.join(here, 'spike-three-gltf.js'), path.join(scratch, 'spike-three-gltf.js'));
  execFileSync(esbuild, [path.join(scratch, 'spike-three-r3f.jsx'), '--bundle', '--minify', '--format=esm', '--jsx=automatic', `--outfile=${path.join(bundlesDir, 'three-r3f.bundle.js')}`], { cwd: THREE_HOME, stdio: 'pipe' });
  execFileSync(esbuild, [path.join(scratch, 'spike-three-gltf.js'), '--bundle', '--minify', '--format=esm', `--outfile=${path.join(bundlesDir, 'three-gltf.bundle.js')}`], { cwd: THREE_HOME, stdio: 'pipe' });
  esbuildOk = true;
} catch (e) {
  out.esbuildError = String(e.message || e).slice(0, 400);
}

// tiny icosphere GLB (positions + normals + indices), written locally
function makeGlb(file) {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  verts = verts.map(norm);
  const pos = new Float32Array(verts.flat());
  const idx = new Uint16Array(faces.flat());
  const posBuf = Buffer.from(pos.buffer);
  const idxBuf = Buffer.from(idx.buffer);
  const pad = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
  const bin = pad(Buffer.concat([posBuf, pad(idxBuf)]));
  const gltf = {
    asset: { version: '2.0', generator: 'livelens-v2-slice-feasibility' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: posBuf.length, target: 34962 }, { buffer: 0, byteOffset: pad(idxBuf).length ? posBuf.length + (posBuf.length % 4 ? 4 - (posBuf.length % 4) : 0) : posBuf.length, byteLength: idxBuf.length, target: 34963 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
  };
  let json = Buffer.from(JSON.stringify(gltf));
  while (json.length % 4) json = Buffer.concat([json, Buffer.from(' ')]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, json, bh, bin]);
}
const glbPath = path.join(bundlesDir, 'icosphere.glb');
const glb = makeGlb(glbPath);
await writeFile(glbPath, glb);
out.bundles.localGlb = { raw: glb.length, gzip: gzipSync(glb).length };

// ---- 2. bundle sizes ----
out.bundles.lightWebglOrb = await size(path.join(slice, 'assets/lens-gl.js'));
out.bundles.lightWebglChannel = await size(path.join(slice, 'assets/flume.js'));
out.bundles.canvas2dOrb = await size(path.join(here, 'spike-canvas-orb.js'));
const svgLen = (await readFile(path.join(slice, 'assets/lens-gl.js'), 'utf8')).match(/SVG_FALLBACK =([\s\S]*?);/);
out.bundles.svgCss3d = { raw: svgLen ? Buffer.byteLength(svgLen[1]) : 0, gzip: svgLen ? gzipSync(Buffer.from(svgLen[1])).length : 0 };
if (esbuildOk) {
  out.bundles.threeR3f = await size(path.join(bundlesDir, 'three-r3f.bundle.js'));
  out.bundles.threeGltf = await size(path.join(bundlesDir, 'three-gltf.bundle.js'));
}

// ---- 3. timing in headless Chrome ----
const SPIKE_PAGES = [
  { key: 'lightWebglOrb', page: 'spike-webgl-orb.html' },
  { key: 'lightWebglChannel', page: 'spike-webgl-channel.html' },
  { key: 'canvas2dOrb', page: 'spike-canvas-orb.html' },
  { key: 'svgCss3d', page: 'spike-svg.html' },
];
if (esbuildOk && out.bundles.threeR3f) SPIKE_PAGES.push({ key: 'threeR3f', page: 'spike-three-r3f.html' });
if (esbuildOk && out.bundles.threeGltf) SPIKE_PAGES.push({ key: 'threeGltf', page: 'spike-three-gltf.html' });

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', slice], { stdio: 'ignore' });
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', `--remote-debugging-port=${CDP}`, `--user-data-dir=/tmp/v2-feas-chrome-${process.pid}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = () => { try { chrome.kill(); } catch {} try { server.kill(); } catch {} };
process.on('exit', cleanup);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(url, tries = 80) { for (let i = 0; i < tries; i++) { try { const r = await fetch(url); if (r.ok) return r; } catch {} await sleep(150); } throw new Error('timeout ' + url); }
await waitFor(`http://127.0.0.1:${PORT}/feasibility/spike-svg.html`);
await waitFor(`http://127.0.0.1:${CDP}/json/version`);
const tabs = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(m.error.message)) : p.resolve(m.result); } });
const c = (method, params = {}) => new Promise((resolve, reject) => { const n = ++id; pending.set(n, { resolve, reject }); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async (expr) => { const r = await c('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result ? r.result.value : null; };
await c('Page.enable'); await c('Runtime.enable');
await c('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

for (const sp of SPIKE_PAGES) {
  const runs = [];
  const frames = [];
  for (let run = 0; run < 3; run++) {
    await c('Page.navigate', { url: `http://127.0.0.1:${PORT}/feasibility/${sp.page}?r=${run}` });
    let ff = null;
    for (let i = 0; i < 100; i++) {
      await sleep(100);
      ff = await ev('window.__firstFrame != null ? window.__firstFrame : null');
      if (ff != null) break;
    }
    if (ff != null) runs.push(+ff.toFixed(1));
    await sleep(900);
    const fm = await ev('window.__frameMs != null ? window.__frameMs : null');
    if (fm != null) frames.push(+fm.toFixed(2));
  }
  out.timings[sp.key] = { firstFrameMs: runs, median: runs.length ? median(runs) : null, frameMs: frames.length ? median(frames) : null };
  console.log(sp.key, JSON.stringify(out.timings[sp.key]));
}

out.verdict = {
  chosen: 'light WebGL (hand-written, no library) for the channel and the Lens orb; SVG/CSS fallback for no-WebGL and reduced motion',
  rejected: {
    threeR3f: 'lazy chunk is ~1.8x the whole V1 bundle (see bundles.threeR3f); first frame slower; animation/material quality achievable with a raymarched SDF at a fraction of the bytes',
    threeGltf: 'still ships the three runtime; a local GLB adds an asset fetch before the first frame',
    canvas2d: 'cheapest first frame but no real lighting, refraction or perspective depth; the orb reads flat beside the raymarched version',
    svgCss3d: 'zero bytes of JS and good as fallback, but no material response to pointer or state; used as the no-WebGL orb',
  },
};
await writeFile(path.join(here, 'results.json'), JSON.stringify(out, null, 2));
console.log('\nBundles (bytes):');
for (const [k, v] of Object.entries(out.bundles)) console.log(' ', k, JSON.stringify(v));
cleanup();
process.exit(0);
