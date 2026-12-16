#!/usr/bin/env node
/**
 * serve-dist.mjs — dependency-free reference static host for the built bundle.
 *
 * WHAT IT MEASURES / PROVIDES
 *   Nothing on its own. It is the system under test for track-a HTTP load runs: it serves
 *   `frontend/dist` plus the three replay JSON artifacts at the document root, exactly as the
 *   public static host lays them out, and applies the cache semantics that were measured on
 *   the live host (evidence/dot_retest_deployment_truth_2026-12-15.md): every response carries
 *   `cache-control: public, max-age=0, must-revalidate` and a strong ETag, and a conditional
 *   request with a matching ETag gets `304`.
 *
 *   Files are read once at startup into memory and pre-compressed (br + gzip), so this server's
 *   own cost is almost entirely the HTTP stack, not disk I/O. That matters: it makes the server
 *   fast enough that the *generator*, not the server, is usually the first thing to saturate, and
 *   the report says which one it was.
 *
 * HOW TO RUN
 *   node frontend/scripts/load/serve-dist.mjs --port 4190 --artifacts evidence/demo_replay_usgs_verified_2026-12-06
 *   # then: curl -sI http://127.0.0.1:4190/assets/<file>.js
 *   # prints one ready line:  {"ready":true,"port":4190,"pid":1234,...}
 *
 * FLAGS
 *   --port N            listen port (default 4190)
 *   --dist DIR          bundle directory (default ../dist relative to cwd)
 *   --artifacts DIR     extra files copied to the document root (the replay JSONs)
 *   --immutable         send the CDN-style `max-age=31536000, immutable` for /assets/*
 *                       (off by default; the live host does not do this)
 *   --bind ADDR         bind address (default 127.0.0.1)
 */
import { createServer } from 'node:http';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname, resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { brotliCompressSync, gzipSync, constants as zc } from 'node:zlib';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : argv[i + 1];
};
const has = name => argv.includes(`--${name}`);

const port = Number(flag('port', '4190'));
const bind = flag('bind', '127.0.0.1');
const dist = resolve(flag('dist', join(process.cwd(), 'dist')));
const artifacts = flag('artifacts', null);
const immutable = has('immutable');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.avif': 'image/avif'
};

/** Every file under `dist` plus the replay artifacts, as /path -> prepared response bodies. */
const files = new Map();

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else add(full, '/' + relative(dist, full));
  }
}

function add(full, urlPath) {
  const body = readFileSync(full);
  const gz = gzipSync(body, { level: 6 });
  const br = brotliCompressSync(body, {
    params: { [zc.BROTLI_PARAM_QUALITY]: 5, [zc.BROTLI_PARAM_SIZE_HINT]: body.length }
  });
  files.set(urlPath, {
    body,
    gz,
    br,
    gzipBetter: gz.length < body.length,
    brBetter: br.length < body.length,
    etag: `"${createHash('md5').update(body).digest('hex')}"`,
    type: TYPES[extname(full)] ?? 'application/octet-stream',
    bytes: body.length
  });
}

walk(dist);
if (artifacts) {
  for (const name of readdirSync(artifacts)) {
    if (!name.endsWith('.json')) continue;
    add(join(artifacts, name), '/' + name);
  }
}

const isAsset = p => p.startsWith('/assets/');

const server = createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  const file = files.get(url) ?? (url === '/' || url === '' ? files.get('/index.html') : null);
  if (!file) {
    res.writeHead(404, {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': 9,
      'cache-control': 'no-store'
    });
    return res.end('not found');
  }
  if (req.headers['if-none-match'] === file.etag) {
    res.writeHead(304, {
      etag: file.etag,
      'cache-control': immutable && isAsset(url) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate'
    });
    return res.end();
  }
  const accept = String(req.headers['accept-encoding'] ?? '');
  let body = file.body;
  let encoding = null;
  if (/\bbr\b/.test(accept) && file.brBetter) {
    body = file.br;
    encoding = 'br';
  } else if (/\bgzip\b/.test(accept) && file.gzipBetter) {
    body = file.gz;
    encoding = 'gzip';
  }
  const headers = {
    'content-type': file.type,
    'content-length': body.length,
    etag: file.etag,
    vary: 'accept-encoding',
    'cache-control': immutable && isAsset(url) ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
    'last-modified': new Date(0).toUTCString()
  };
  if (encoding) headers['content-encoding'] = encoding;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
});

server.keepAliveTimeout = 30000;
server.listen(port, bind, () => {
  process.stdout.write(
    JSON.stringify({
      ready: true,
      port,
      bind,
      pid: process.pid,
      dist,
      artifacts,
      immutable,
      files: [...files.entries()].map(([p, f]) => ({ path: p, bytes: f.bytes, gzip: f.gz.length, br: f.br.length }))
    }) + '\n'
  );
});
