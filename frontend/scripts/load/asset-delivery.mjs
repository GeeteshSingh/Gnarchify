#!/usr/bin/env node
/**
 * asset-delivery.mjs — what one visit costs and what that implies for a static host.
 *
 * WHAT IT MEASURES
 *   1. Byte cost of the build: every file in `frontend/dist` raw / gzip / brotli.
 *   2. The cache contract the server actually serves: status + cache-control + etag for a cold
 *      GET and for a conditional GET, so "cached" and "uncached" are measured rather than assumed.
 *   3. The requests/sec ceiling implied by the bytes-per-visit figure at 10 / 100 / 1000 Mbit/s,
 *      for a first visit (everything transferred) and a repeat visit (document + 304s).
 *
 *   This is arithmetic on measured byte counts. It is an implication, not a measurement of a
 *   host, and the report says so.
 *
 * HOW TO RUN
 *   node frontend/scripts/load/serve-dist.mjs --port 4190 --dist frontend/dist &
 *   node frontend/scripts/load/asset-delivery.mjs --port 4190 --dist frontend/dist \
 *        --out evidence/scalability/track-a
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname, relative, resolve } from 'node:path';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';
import http from 'node:http';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : argv[i + 1];
};
const PORT = Number(flag('port', '4190'));
const DIST = resolve(flag('dist', join(process.cwd(), 'dist')));
const OUT = flag('out', null);

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

function request(path, headers = {}) {
  return new Promise((ok, bad) => {
    http
      .get({ host: '127.0.0.1', port: PORT, path, headers }, res => {
        res.resume();
        res.on('end', () =>
          ok({ status: res.statusCode, headers: res.headers })
        );
      })
      .on('error', bad);
  });
}

const files = walk(DIST)
  .map(full => {
    const body = readFileSync(full);
    return {
      path: '/' + relative(DIST, full).split('\\').join('/'),
      raw: body.length,
      gzip: gzipSync(body, { level: 6 }).length,
      brotli: brotliCompressSync(body, { params: { [zc.BROTLI_PARAM_QUALITY]: 5, [zc.BROTLI_PARAM_SIZE_HINT]: body.length } }).length
    };
  })
  .sort((a, b) => b.gzip - a.gzip);

const doc = files.find(f => f.path === '/index.html');
const assets = files.filter(f => f.path.startsWith('/assets/'));

const headers = [];
for (const f of [doc, ...assets]) {
  const cold = await request(f.path, { 'accept-encoding': 'gzip, br' });
  const cond = await request(f.path, { 'accept-encoding': 'gzip, br', 'if-none-match': cold.headers.etag ?? '' });
  headers.push({
    path: f.path,
    cold_status: cold.status,
    cold_cache_control: cold.headers['cache-control'],
    cold_etag: cold.headers.etag,
    cold_content_encoding: cold.headers['content-encoding'],
    conditional_status: cond.status,
    conditional_bytes: cond.status === 304 ? 0 : Number(cond.headers['content-length'] ?? 0)
  });
}

const coldVisitBytes = (doc?.gzip ?? 0) + assets.reduce((a, f) => a + f.gzip, 0);
const warmVisitBytes = (doc?.gzip ?? 0) + assets.length * 0; // 304 responses carry headers only

const ceilings = [10, 100, 1000].map(mbit => ({
  link_mbit: mbit,
  cold_visits_per_s: Math.floor((mbit * 1e6) / 8 / coldVisitBytes),
  warm_visits_per_s_bandwidth_bound: null,
  note: 'warm visits are bound by requests and latency, not bytes; the 304 revalidation is header-only'
}));

const result = {
  dist: DIST,
  server_port: PORT,
  files,
  totals: {
    raw: files.reduce((a, f) => a + f.raw, 0),
    gzip: files.reduce((a, f) => a + f.gzip, 0),
    brotli: files.reduce((a, f) => a + f.brotli, 0),
    js_gzip: assets.filter(f => f.path.endsWith('.js')).reduce((a, f) => a + f.gzip, 0),
    css_gzip: assets.filter(f => f.path.endsWith('.css')).reduce((a, f) => a + f.gzip, 0)
  },
  headers,
  visits: {
    cold_bytes_gzip: coldVisitBytes,
    cold_requests: 1 + assets.length,
    warm_bytes_gzip: warmVisitBytes,
    warm_requests: 1 + assets.length,
    note: 'cold = document + every asset at full weight; warm = document + one 304 per asset (the live host sends max-age=0, must-revalidate, so a repeat navigation revalidates)'
  },
  implied_ceiling_cold: ceilings
};

if (OUT) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'asset-delivery.json'), JSON.stringify(result, null, 2));
}

const lines = [];
lines.push('path                                  raw      gzip    brotli');
for (const f of files) lines.push(`${f.path.padEnd(36)} ${String(f.raw).padStart(7)} ${String(f.gzip).padStart(8)} ${String(f.brotli).padStart(8)}`);
lines.push('');
lines.push('headers (cold / conditional):');
for (const h of headers) lines.push(`${h.path}  ${h.cold_status} ${h.cold_cache_control}  cond=${h.conditional_status} etag=${h.cold_etag}`);
lines.push('');
lines.push(`cold visit: ${coldVisitBytes} bytes gzip over ${1 + assets.length} requests`);
lines.push(`warm visit: document only + ${assets.length} × 304`);
for (const c of ceilings) lines.push(`${c.link_mbit} Mbit/s -> ${c.cold_visits_per_s} cold visits/s`);
process.stdout.write(lines.join('\n') + '\n');
