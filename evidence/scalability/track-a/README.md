# Track A — run conditions

Everything in this directory was produced on one laptop, against the **production-built bundle served
locally**. No request in this directory was sent to livelens.pages.dev, Wikimedia, USGS or any other
third party.

## Hardware

| Item | Value |
|---|---|
| Host | `opstree-Latitude-3410` (Dell Latitude 3410) |
| CPU | Intel Core i5-10310U @ 1.70 GHz — 4 physical cores, 8 threads (2 SMT), 6 MiB L3 |
| RAM | 15,752 MB total (≈15.4 GiB), 8 GiB swap |
| Disk | Kingston SNVS500G NVMe, 457 G, 189 G free at run time |
| OS | Ubuntu 24.04.5 LTS, kernel 6.8.0-155-generic, x86_64 |
| Power | on AC, battery fully charged, `cpu` governor default (`schedutil`) |
| Locked section | none — the i5-10310U is a low-power U-series part, so absolute throughput here is far below a server CPU |

Other work was running on this machine throughout (Kafka/Java from the local stack, a desktop
browser). It was deliberately not stopped: it belongs to other crew work. The cost is measured rather
than assumed — every HTTP step records `ambient_cpu_pct_of_host`, the host-wide busy percentage minus
the CPU the generator and the server actually consumed. Ambient sat between 27% and 44% of the host
across the runs, and the idle baseline in `idle-baseline.txt` (11% busy, load1 2.87) was taken under
the same lock immediately before the first measured run.

## Software

| Item | Version |
|---|---|
| Commit tested | `24ccf83` (`24ccf832e0cbb51474c2ddc71f31cf13fc2a4ae8`), branch `main` |
| Node | v22.23.1 |
| npm | 12.0.2 |
| Vite | 7.3.8 (from `frontend/package-lock.json`) |
| Chromium | Google Chrome for Testing 159.0.8154.6 (`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`) |
| Playwright (driver only, not shipped) | 1.65.0 |
| Static host under test | `frontend/scripts/load/serve-dist.mjs` (this repo, dependency-free `node:http`) |

Build produced by `cd frontend && npm ci && npm run build`:

| File | Raw | gzip | brotli | sha256 (first 16) |
|---|---|---|---|---|
| `index.html` | 404 B | 283 B | 187 B | — |
| `assets/index-BFY06bYn.js` | 474,484 B | 138,777 B | 129,001 B | `1bc842d706971a7d` |
| `assets/index-Czq9WB3s.css` | 79,090 B | 12,997 B | 12,506 B | `d13395cd63f5d07d` |

One visit to a public page is the document plus both assets: **3 requests, 152,057 B gzip**
(`asset-delivery.json`).

## Tool licence review

| Tool | Licence | Verdict |
|---|---|---|
| `k6` | AGPL-3.0 | **Not used.** It is acceptable as a local test tool that is never distributed with the product, but it is not installed on this host and the measurement did not need it, so the question was avoided rather than argued. |
| `node:http` generator (`http-load.mjs`) | Node.js is MIT; the script is entirely `node:http`, `node:zlib`, `node:fs` — no dependency | **Used for all HTTP load.** Zero install, zero distributed code, licence unambiguous. |
| Playwright | Apache-2.0 | Test driver only, resolved from an existing install under `~/.capy/work/gnar-retest/`, never added to `frontend/package.json`. |
| Chromium / Chrome for Testing | BSD-3-Clause | Browser under test, already on the host. |

No new runtime dependency was added to `frontend/package.json`. `frontend/scripts/load/` holds plain
ESM scripts run with `node` directly.

## Why the static host is a reference host, not a CDN

`serve-dist.mjs` reads `frontend/dist` into memory at startup and pre-compresses each file, so it has no
disk I/O and no TLS. It reproduces the cache semantics that were measured on the live host
(`evidence/dot_retest_deployment_truth_2026-12-15.md`): `cache-control: public, max-age=0, must-revalidate`
plus a strong ETag on every file, and `304` for a matching `If-None-Match`.

That makes two things true, and both matter when reading the numbers:

- Its throughput is a **ceiling for one Node process serving these bytes**, i.e. a lower bound on what
  a real static host achieves. It is not a proxy for Cloudflare Pages, and nothing here is extrapolated
  to production.
- Because it is fast, the **generator** is often the first thing to saturate. That is why every step
  records generator and server CPU separately, and why the report names the steps where the generator
  was the limit.

## Files

| File | What it holds |
|---|---|
| `idle-baseline.txt` | host CPU/load with no load applied, under the lock |
| `http/http-warm-p1.{json,csv}` | single generator process: the generator-bound series (10 → 3,000 VU) |
| `http/http-warm-p4.{json,csv}` | four generator processes: the coherent 500 → 15,000 VU series quoted in the report |
| `http/http-cold-p4.{json,csv}` | first-visit load: document and full asset bytes on every visit |
| `browser/browser-main.{json,csv}` | 1/4/8 contexts at 1440×900 and 390×844 |
| `browser/browser-max.{json,csv}` | 12 and 16 contexts at 1440×900 |
| `browser/browser-limit.{json,csv}` | 24 and 32 contexts |
| `browser/browser-ceiling.{json,csv}` | 48 and 64 contexts |
| `asset-delivery.{json,txt}` | byte cost per visit, served cache headers, implied ceilings |
| `rebuild-c0b9dec/` | the same bundle rebuilt after merging `main` at `c0b9dec` (metadata + favicon work): byte cost per file, served headers, one single-context browser journey — the favicon now loads 200, so the 404 recorded at `24ccf83` no longer applies |
| `memory-after-load.txt` | server RSS at baseline, at peak, and after idle, across two identical 15,000-user runs |
| `lock-record-*.json` | lock holder, begin/end UTC and wall seconds per run |
| `lock-log.txt` | the lock window of every run in this thread |
| `server-*.log` | the reference host's stdout for each phase (its ready line and file inventory) |

Each `http/*.json` step records: virtual users, requests, requests/s, success rate over **every
attempt** (a dropped socket counts as a failure), connection errors by code, p50/p95/p99/p99.9/max,
status classes, bytes served, Mbit/s, generator CPU as a fraction of one core, server CPU as a fraction
of one core, host CPU busy, ambient CPU, per-CPU busy, load average at start and end, server RSS at
start and end, and the wall clock of the measured window.
