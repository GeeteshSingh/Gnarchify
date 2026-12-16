#!/usr/bin/env node
/**
 * http-load.mjs — closed-loop HTTP load generator for the built static bundle.
 *
 * WHAT IT MEASURES
 *   Static delivery under concurrency: for each step it holds N concurrent virtual users against
 *   the local reference static host, records requests/sec, success rate, p50/p95/p99 latency,
 *   bytes served, error classes, and — separately — the CPU time consumed by the generator and by
 *   the server process, plus host-wide CPU/RAM. That separation is the point: a step where the
 *   generator is at ~100% of a core while the server is not is a generator limit, not a product
 *   limit, and the report labels it that way.
 *
 *   Virtual users are closed-loop (each waits for its response before issuing the next request),
 *   which is what "N concurrent users" means for a static site.
 *
 * HOW TO RUN
 *   # 1. build and serve
 *   (cd frontend && npm run build)
 *   node frontend/scripts/load/serve-dist.mjs --port 4190 \
 *        --artifacts evidence/demo_replay_usgs_verified_2026-12-06 &
 *   # 2. load (wrap the timed part in the shared lock — see run-http.sh)
 *   node frontend/scripts/load/http-load.mjs --port 4190 --steps 10,100,500,1000 \
 *        --mode warm --processes 2 --out evidence/scalability/track-a/http
 *
 * FLAGS
 *   --port N            server port (default 4190)
 *   --host               127.0.0.1 (default)
 *   --steps a,b,c       virtual-user counts, run in order (default 10,100,500,1000)
 *   --duration S        seconds of measurement per step after ramp (default 15)
 *   --ramp S            seconds of unmeasured warm-up per step (default 3)
 *   --mode cold|warm    cold = index + full JS + CSS every visit;
 *                       warm = index + conditional 304 for JS and CSS (the live host's
 *                       `max-age=0, must-revalidate` behaviour for a repeat visitor). Default warm.
 *   --processes N       generator worker processes (default 1). Raise it when generator CPU is the
 *                       ceiling; the parent aggregates all workers.
 *   --server-pid P      PID of serve-dist.mjs, so per-step server CPU can be attributed
 *   --out DIR           directory for <label>-<step>.json and steps.csv
 *   --label NAME        name for this run (default derived from mode/processes/timestamp)
 *   --max-load-1m X     abort before a step if the host 1-minute load average is above X
 *   --lock-note TEXT    recorded verbatim in every result file (e.g. the flock holder + wall time)
 */
import http from 'node:http';
import { mkdirSync, writeFileSync, readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { cpus } from 'node:os';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i === -1 ? def : argv[i + 1];
};
const has = name => argv.includes(`--${name}`);
const num = (name, def) => Number(flag(name, String(def)));

const isWorker = has('worker');

const MODE = flag('mode', 'warm');
const HOST = flag('host', '127.0.0.1');
const PORT = num('port', 4190);
const STEPS = String(flag('steps', '10,100,500,1000')).split(',').map(s => Number(s.trim())).filter(n => n > 0);
const DURATION = num('duration', 15);
const RAMP = num('ramp', 3);
const PROCESSES = num('processes', 1);
const SERVER_PID = num('server-pid', 0) || null;
const OUT = flag('out', null);
const MAX_LOAD = flag('max-load-1m', null) === null ? null : num('max-load-1m', 0);
const LOCK_NOTE = flag('lock-note', '');
const LABEL = flag('label', `${MODE}-p${PROCESSES}`);

const nowNs = () => process.hrtime.bigint();

/** Asset URLs of the built bundle, discovered from the served index.html (or passed in by the
 * parent through ASSETS_JSON for worker processes). */
let ASSETS = process.env.ASSETS_JSON ? JSON.parse(process.env.ASSETS_JSON) : { js: [], css: [] };

/** The request sequence one "visit" makes: the document, then every hashed asset in it. */
function visitPlan() {
  const assets = [...ASSETS.js, ...ASSETS.css].map(p => ({ path: p, conditional: MODE !== 'cold' }));
  return [{ path: '/', conditional: false }, ...assets];
}

let ASSET_ETAGS = new Map(process.env.ETAGS_JSON ? JSON.parse(process.env.ETAGS_JSON) : []);

function get(path, headers = {}) {
  return new Promise((ok, bad) => {
    http.get({ host: HOST, port: PORT, path, headers }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => (body += c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', bad);
  });
}

/** Read the document once, take the hashed asset URLs from it, then cache the asset ETags.
 *  This preflight also proves the server is up before the timed run starts. */
async function discover() {
  const doc = await get('/', { 'accept-encoding': 'identity' });
  if (doc.status !== 200) throw new Error(`preflight GET / returned ${doc.status}`);
  const pick = re => [...doc.body.matchAll(re)].map(m => m[1]);
  ASSETS = {
    js: pick(/<script[^>]+src="(\/assets\/[^"]+\.js)"/g),
    css: pick(/<link[^>]+href="(\/assets\/[^"]+\.css)"/g)
  };
  if (!ASSETS.js.length) throw new Error('no hashed JS asset found in index.html');
}

async function fetchEtags() {
  for (const p of visitPlan()) {
    if (!p.conditional) continue;
    const r = await get(p.path, { 'accept-encoding': 'gzip' });
    ASSET_ETAGS.set(p.path, r.headers.etag);
  }
}

/** One virtual user: loop until `until`, recording every request. */
function runVu(agent, plan, until, sink) {
  const next = i => {
    if (nowNs() >= until) return;
    const spec = plan[i % plan.length];
    const headers = { 'accept-encoding': 'gzip, br', connection: 'keep-alive' };
    if (spec.conditional) {
      const etag = ASSET_ETAGS.get(spec.path);
      if (etag) headers['if-none-match'] = etag;
    }
    const t0 = nowNs();
    const req = http.request({ host: HOST, port: PORT, path: spec.path, agent, method: 'GET', headers }, res => {
      let bytes = 0;
      res.on('data', c => (bytes += c.length));
      res.on('end', () => {
        sink.record(nowNs() - t0, res.statusCode ?? 0, bytes);
        res.statusCode === 304 ? sink.revalidate() : sink.full();
        next(i + 1);
      });
      res.on('error', err => {
        sink.error(err.code ?? 'RES_ERROR');
        next(i + 1);
      });
    });
    req.setTimeout(20000, () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', err => {
      sink.error(err.code ?? 'REQ_ERROR');
      next(i + 1);
    });
    req.end();
  };
  next(0);
}

/** Live counters for one worker; `sample()` turns them into a per-step delta. */
function makeSink() {
  let latencies = [];
  const status = new Map();
  const errors = new Map();
  let bytes = 0;
  let full = 0;
  let reval = 0;
  return {
    record(ns, code, n) {
      latencies.push(Number(ns) / 1e6);
      status.set(code, (status.get(code) ?? 0) + 1);
      bytes += n;
    },
    error(code) {
      errors.set(code, (errors.get(code) ?? 0) + 1);
    },
    full() {
      full += 1;
    },
    revalidate() {
      reval += 1;
    },
    take() {
      const out = {
        latencies,
        status: Object.fromEntries(status),
        errors: Object.fromEntries(errors),
        bytes,
        full,
        reval
      };
      latencies = [];
      status.clear();
      errors.clear();
      bytes = 0;
      full = 0;
      reval = 0;
      return out;
    }
  };
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[i];
}

function cpuTicks(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const close = stat.lastIndexOf(')');
    const f = stat.slice(close + 2).split(' ');
    // utime=13, stime=14 counted from field 1 after the comm field
    return Number(f[11]) + Number(f[12]);
  } catch {
    return null;
  }
}

function rssKb(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const m = /VmRSS:\s+(\d+)/.exec(status);
    return m ? Number(m[1]) : null;
  } catch {
    return null;
  }
}

function hostCpu() {
  const parts = readFileSync('/proc/stat', 'utf8').split('\n')[0].split(/\s+/).slice(1).map(Number);
  const idle = parts[3] + (parts[4] ?? 0);
  const total = parts.reduce((a, b) => a + b, 0);
  return { idle, total };
}

function hostRam() {
  const t = readFileSync('/proc/meminfo', 'utf8');
  const get = k => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(t)[1]);
  return { total_mb: Math.round(get('MemTotal') / 1024), available_mb: Math.round(get('MemAvailable') / 1024) };
}

function loadAvg() {
  return Number(readFileSync('/proc/loadavg', 'utf8').split(' ')[0]);
}

/* ---------------------------------------------------------------- worker mode */

if (isWorker) {
  const sink = makeSink();
  const vus = Number(process.env.VU);
  const runSeconds = Number(process.env.RUN_SECONDS);
  const rampMs = Number(process.env.RAMP) * 1000;
  const agent = new http.Agent({ keepAlive: true, maxSockets: vus, maxFreeSockets: vus });
  const plan = visitPlan();
  const hardStop = nowNs() + BigInt(Math.round((runSeconds + Number(process.env.RAMP)) * 1e9));

  let measuredFrom = null;
  let cpuAtRamp = cpuTicks(process.pid);

  const resetAtRamp = () => {
    sink.take();
    measuredFrom = nowNs();
    cpuAtRamp = cpuTicks(process.pid);
  };

  for (let i = 0; i < vus; i++) runVu(agent, plan, hardStop, sink);

  const sampler = setInterval(() => {
    if (measuredFrom === null) return;
    process.send({ type: 'sample', ...sink.take() });
  }, 1000);

  setTimeout(resetAtRamp, rampMs);

  setTimeout(() => {
    clearInterval(sampler);
    const snap = sink.take();
    const cpuTicksEnd = cpuTicks(process.pid);
    process.send({
      type: 'final',
      ...snap,
      wall_seconds: Number(nowNs() - (measuredFrom ?? hardStop)) / 1e9,
      cpu_seconds: (cpuTicksEnd - cpuAtRamp) / 100
    });
    agent.destroy();
    process.exit(0);
  }, (runSeconds + Number(process.env.RAMP)) * 1000 + 300);
} else {
  /* -------------------------------------------------------------- parent mode */

  const agg = () => {
    let latencies = [];
    const status = new Map();
    const errors = new Map();
    let bytes = 0;
    let full = 0;
    let reval = 0;
    return {
      add(m) {
        latencies.push(...m.latencies);
        bytes += m.bytes;
        full += m.full;
        reval += m.reval;
        for (const [c, n] of Object.entries(m.status)) status.set(Number(c), (status.get(Number(c)) ?? 0) + n);
        for (const [c, n] of Object.entries(m.errors)) errors.set(c, (errors.get(c) ?? 0) + n);
      },
      result() {
        latencies.sort((a, b) => a - b);
        const responses = [...status.values()].reduce((a, b) => a + b, 0);
        const failed = [...errors.values()].reduce((a, b) => a + b, 0);
        const attempts = responses + failed;
        const okCount = [...status.entries()].filter(([c]) => c >= 200 && c < 400).reduce((a, [, n]) => a + n, 0);
        return {
          requests: responses,
          connection_errors: failed,
          // success is measured against every attempt, so a dropped connection counts as a failure
          success_rate_pct: attempts ? +((okCount / attempts) * 100).toFixed(3) : 0,
          p50_ms: +pct(latencies, 50).toFixed(2),
          p95_ms: +pct(latencies, 95).toFixed(2),
          p99_ms: +pct(latencies, 99).toFixed(2),
          p999_ms: +pct(latencies, 99.9).toFixed(2),
          max_ms: +(latencies[latencies.length - 1] ?? 0).toFixed(2),
          status_classes: Object.fromEntries(
            [...status.entries()].reduce((m, [c, n]) => {
              const k = `${Math.floor(c / 100)}xx`;
              m.set(k, (m.get(k) ?? 0) + n);
              return m;
            }, new Map())
          ),
          errors: Object.fromEntries(errors),
          bytes_served: bytes,
          full_responses: full,
          revalidations_304: reval
        };
      }
    };
  };

  const runStep = vu =>
    new Promise((ok, bad) => {
      const per = Math.max(1, Math.floor(vu / PROCESSES));
      const split = Array.from({ length: PROCESSES }, (_, i) => (i === 0 ? vu - per * (PROCESSES - 1) : per));
      const sink = agg();
      const workers = [];
      const cpuStarts = new Map();
      const load1Start = loadAvg();
      const hostStart = hostCpu();
      const cpuGridStart = gridSnapshot();
      const srvTicks0 = SERVER_PID ? cpuTicks(SERVER_PID) : null;
      const srvRss0 = SERVER_PID ? rssKb(SERVER_PID) : null;
      const t0 = nowNs();
      let finished = 0;
      let wall = 0;
      let cpuSeconds = 0;

      for (const w of split) {
        const child = fork(process.argv[1], [...argv, '--worker'], {
          env: { ...process.env, VU: String(w), RUN_SECONDS: String(DURATION), RAMP: String(RAMP), ASSETS_JSON: JSON.stringify(ASSETS), ETAGS_JSON: JSON.stringify([...ASSET_ETAGS]) },
          stdio: ['ignore', 'inherit', 'inherit', 'ipc']
        });
        workers.push(child);
        child.on('message', m => {
          if (m.type === 'final') {
            wall = Math.max(wall, m.wall_seconds);
            cpuSeconds += m.cpu_seconds;
            sink.add(m);
          } else if (m.type === 'sample') {
            sink.add(m);
          }
        });
        child.on('error', bad);
        child.on('exit', () => {
          finished += 1;
          if (finished === workers.length) {
            const hostEnd = hostCpu();
            const cpuGridEnd = gridSnapshot();
            const srvTicks1 = SERVER_PID ? cpuTicks(SERVER_PID) : null;
            const srvRss1 = SERVER_PID ? rssKb(SERVER_PID) : null;
            const r = sink.result();
            ok({
              vu,
              workers: split,
              measured_wall_seconds: +wall.toFixed(2),
              ...r,
              rps: +(r.requests / wall).toFixed(1),
              mbit_per_s: +((r.bytes_served * 8) / wall / 1e6).toFixed(2),
              generator_cpu_pct_of_one_core: +((cpuSeconds / wall) * 100).toFixed(1),
              generator_cpu_pct_of_host: +(((cpuSeconds / wall) * 100) / cpus().length).toFixed(1),
              server_cpu_pct_of_one_core:
                srvTicks0 !== null && srvTicks1 !== null ? +(((srvTicks1 - srvTicks0) / 100 / wall) * 100).toFixed(1) : null,
              server_rss_mb_start: srvRss0 !== null ? +(srvRss0 / 1024).toFixed(1) : null,
              server_rss_mb_end: srvRss1 !== null ? +(srvRss1 / 1024).toFixed(1) : null,
              host_cpu_busy_pct: +(((hostEnd.total - hostEnd.idle - (hostStart.total - hostStart.idle)) / (hostEnd.total - hostStart.total)) * 100).toFixed(1),
              // host-wide busy %, minus the CPU the generator and server actually consumed, is what
              // other work on this machine used during the step. It documents contamination.
              ambient_cpu_pct_of_host: +(
                ((hostEnd.total - hostEnd.idle - (hostStart.total - hostStart.idle)) / (hostEnd.total - hostStart.total)) * 100 -
                ((cpuSeconds / wall) * 100 + ((srvTicks0 !== null && srvTicks1 !== null ? (srvTicks1 - srvTicks0) / 100 / wall : 0) * 100)) / cpus().length
              ).toFixed(1),
              per_cpu_busy_pct: cpuGridEnd.map((c, i) => {
                const b = cpuGridStart[i];
                const dt = c.total - b.total;
                return dt ? +(((c.total - c.idle - (b.total - b.idle)) / dt) * 100).toFixed(0) : 0;
              }),
              host_ram_end: hostRam(),
              load1_at_start: load1Start,
              load1_at_end: loadAvg(),
              step_started_utc: new Date(Date.now() - wall * 1000).toISOString()
            });
          }
        });
      }
    });

  function gridSnapshot() {
    return cpus().map(c => ({ idle: c.times.idle, total: Object.values(c.times).reduce((a, b) => a + b, 0) }));
  }

  const main = async () => {
    await discover();
    await fetchEtags();
    process.stderr.write(`[${LABEL}] assets: ${[...ASSETS.js, ...ASSETS.css].join(', ')}\n`);
    const results = [];
    for (const vu of STEPS) {
      if (MAX_LOAD !== null) {
        const l = loadAvg();
        if (l > MAX_LOAD) {
          results.push({ vu, aborted: true, reason: `host load1 ${l} > --max-load-1m ${MAX_LOAD}` });
          process.stderr.write(`[${LABEL}] aborted at vu=${vu}: ${results.at(-1).reason}\n`);
          break;
        }
      }
      const r = await runStep(vu);
      r.lock_note = LOCK_NOTE;
      r.mode = MODE;
      r.processes = PROCESSES;
      results.push(r);
      process.stderr.write(
        `[${LABEL}] vu=${vu} rps=${r.rps} ok=${r.success_rate_pct}% p50=${r.p50_ms} p95=${r.p95_ms} p99=${r.p99_ms} gen=${r.generator_cpu_pct_of_one_core}%c srv=${r.server_cpu_pct_of_one_core}%c\n`
      );
    }
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      writeFileSync(
        join(OUT, `${LABEL}.json`),
        JSON.stringify({ label: LABEL, mode: MODE, processes: PROCESSES, duration_s: DURATION, ramp_s: RAMP, lock_note: LOCK_NOTE, results }, null, 2)
      );
      const cols = ['vu', 'rps', 'success_rate_pct', 'p50_ms', 'p95_ms', 'p99_ms', 'p999_ms', 'generator_cpu_pct_of_one_core', 'server_cpu_pct_of_one_core', 'host_cpu_busy_pct', 'mbit_per_s', 'requests', 'errors'];
      const lines = [cols.join(',')];
      for (const r of results) {
        lines.push(cols.map(c => (c === 'errors' ? JSON.stringify(r.errors ?? {}) : r[c] ?? '')).join(','));
      }
      writeFileSync(join(OUT, `${LABEL}.csv`), lines.join('\n') + '\n');
    }
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  };

  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
