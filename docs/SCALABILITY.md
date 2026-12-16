# Scalability — measured limits on a single laptop

This document reports **what was measured** during a bounded, zero-cost scalability validation of
LiveLens (Gnarchify) at commit `24ccf83`. It is engineering evidence, not a capacity plan. Every number
below is tied to a raw file under `evidence/scalability/`; nothing here is extrapolated to a production
host, Cloudflare Pages, Wikimedia/USGS, or an arbitrary user count.

Two independent track threads produced the raw evidence and scripts; a third (this) thread re-ran spot
checks and consolidated. Where a track's headline did not reproduce, that is stated in
[Verification](#verification-what-was-reproduced) and in [`PERFORMANCE_LIMITS.md`](PERFORMANCE_LIMITS.md).
Charts are generated from the raw files by [`scalability/make_charts.py`](scalability/make_charts.py)
(stdlib only, no dependency added) and live in `docs/scalability/*.svg`.

## Method

Four separate measurements, kept separate, per `docs/MASTER_SPEC.md` §10:

| Track | What | Harness | Raw evidence |
|---|---|---|---|
| A — HTTP | static bundle under closed-loop HTTP load, warm (304 revalidations) and cold (full asset bytes) | `frontend/scripts/load/http-load.mjs` (node:http, no dependency) | `evidence/scalability/track-a/http/` |
| A — browser | real headless Chromium rendering and interaction, one context per concurrent user | `frontend/scripts/load/browser-concurrency.mjs` (Playwright driver, not shipped) | `evidence/scalability/track-a/browser/` |
| B — API | read-heavy (95/5) requests against the local read-only API | `scripts/load/api_load.py` | `evidence/scalability/track-bc/track-b_*.json`, `evidence/scalability/qa/` |
| C — pipeline | synthetic events through a real local broker into the Bronze→Silver consumer | `scripts/load/pipeline_bench.py`, `scripts/load/drain_bench.py` | `evidence/scalability/track-bc/track-c_*.json` |
| D — resilience | deliberate, time-boxed faults (broker restart, slow consumer, upstream outage, traffic spike) injected and restored against the local stack | `scripts/load/failure_inject.sh`, `scripts/load/burst_probe.py` | `evidence/scalability/track-bc/track-d_{broker,slow,outage}.json` |

Rules that kept the numbers honest:

- All measured runs on this host were serialised through one advisory lock,
  `flock ~/.capy/work/scalability.lock`, so no two tracks loaded the machine at once.
  `evidence/scalability/track-a/lock-log.txt` lists every locked window.
- HTTP load ran only against the **production-built bundle served locally**
  (`frontend/scripts/load/serve-dist.mjs`). No request went to `livelens.pages.dev`, Wikimedia, USGS
  or any third party.
- Pipeline events are **synthetic** (`scripts/load/synth_events.py`) and labelled `"synthetic": true`
  in every result file.
- Generator CPU and server CPU are recorded **separately** at every HTTP step, so a generator
  bottleneck is never reported as a server limit.
- Latency is reported as a distribution (p50/p95/p99/p99.9/max), never as a single figure.

## Environment (exact)

| Item | Value |
|---|---|
| Host | `opstree-Latitude-3410` (Dell Latitude 3410), on AC power |
| CPU | Intel Core i5-10310U @ 1.70 GHz — 4 physical cores, 8 threads (2-way SMT), 6 MiB L3, low-power U-series |
| RAM | 15,752 MB total, 8,192 MB swap; ~6 GB available while other crew stacks ran |
| Disk | Kingston SNVS500G NVMe, 457 G, ~190 G free at run time |
| OS / kernel | Ubuntu 24.04.5 LTS, kernel 6.8.0-155-generic, x86_64 |
| Node / npm | v22.23.1 / 12.0.2 |
| Vite | 7.3.8 |
| Chromium | Google Chrome for Testing 159.0.8154.6 (`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`) |
| Playwright (driver only) | 1.65.0 |
| Python | 3.12.3 (`.venv`) |
| confluent-kafka | 2.16.2 |
| Kafka broker | `apache/kafka:4.4.0` (digest `sha256:833b867a…`), Docker 29.1.3, containers under project `gnar70ls` / `gnar71ls` |
| Commit tested | `24ccf83` (`24ccf832e0cbb51474c2ddc71f31cf13fc2a4ae8`), branch `main` |

Other crew work (Kafka/Java from the local stack, a desktop browser) ran throughout and was
deliberately not stopped. Its cost is measured, not assumed: every HTTP step records
`ambient_cpu_pct_of_host`, which sat between **27% and 44%** of the host. Because of this, absolute
throughput is lower than a quiet host would give; the *shape* (where each component saturates) is
what these runs establish.

Build under test (`cd frontend && npm ci && npm run build`):

| File | Raw | gzip | brotli |
|---|---|---|---|
| `index.html` | 404 B | 283 B | 187 B |
| `assets/index-BFY06bYn.js` | 474,484 B | 138,777 B | 129,001 B |
| `assets/index-Czq9WB3s.css` | 79,090 B | 12,997 B | 12,506 B |

One cold visit is the document plus both assets: **3 requests, 152,057 B gzip**
(`evidence/scalability/track-a/asset-delivery.json`).

## Measured results

### A — frontend HTTP throughput (warm, four generator processes)

From `evidence/scalability/track-a/http/http-warm-p4.csv`:

| Concurrent users | req/s | success | p50 ms | p95 ms | p99 ms | server CPU (of 1 core) |
|---:|---:|---:|---:|---:|---:|---:|
| 500 | 11,746.8 | 100% | 38.53 | 68.21 | 92.03 | 114.5% |
| 1,000 | 12,591.7 | 100% | 73.29 | 121.95 | 153.06 | 109% |
| 2,000 | 13,935.1 | 100% | 103.07 | 130.83 | 149.37 | 116.9% |
| 4,000 | 12,990.3 | 100% | 157.47 | 217.86 | 278.68 | 117.1% |
| 5,000 | 12,930.9 | 100% | 348.29 | 410.13 | 440.46 | 119% |
| 10,000 | 12,850.1 | 100% | 531.47 | 644.38 | 722.54 | 116.9% |
| 15,000 | 12,163.2 | **99.947%** | 893.71 | 1,170.32 | 1,220.36 | 119.7% |

At 15,000 users, 96 client sockets dropped (`ECONNRESET`) out of 181,645 requests; there were **no
server-side 5xx**. Throughput is flat from ~2,000 to ~15,000 users: the server is saturated and only
latency grows. The server CPU column is the tell — `serve-dist.mjs` pins one core (≈1.1–1.2 cores of
one core available to it), so **one Node process is the wall at ~12–14k req/s** on this host.

Warm is dominated by `304 Not Modified` revalidations (small bytes, so the 5–7 Mbit/s column is not a
bandwidth figure).

Single-process generator (`http-warm-p1.csv`) tops out at ~10.7–10.9k req/s at 10–500 users before the
**generator** saturates (generator CPU 98–113% of one core); the four-process series above is what
exposes the server ceiling. See [where the generator was the limit](#where-the-generator-or-host-was-the-limit).

### A — frontend HTTP, cold (full bytes each visit)

From `evidence/scalability/track-a/http/http-cold-p4.csv`:

| Concurrent users | req/s | success | p95 ms | Gbit/s |
|---:|---:|---:|---:|---:|
| 100 | 9,623.3 | 100% | 18.89 | 3.64 |
| 500 | 9,981.1 | 100% | 66.86 | 3.77 |
| 1,000 | 8,689.1 | 100% | 164.77 | 3.29 |
| 2,000 | 7,477.9 | 100% | 320.99 | 2.83 |
| 4,000 | 9,176.3 | 100% | 466.96 | 3.46 |

Cold delivery serves **~3.3–3.8 Gbit/s and ~9–10k req/s** before the same one-core server ceiling
reappears. Bandwidth, not request count, is the practical limit for cold visits:

| Link | cold visits/s implied by 152 kB gzip per visit |
|---|---|
| 10 Mbit/s | 8 |
| 100 Mbit/s | 82 |
| 1,000 Mbit/s | 822 |

(`asset-delivery.json`.) These are arithmetic from the measured bundle size, not a measurement.

### A — browser concurrency (real Chromium, 1440×900)

From `evidence/scalability/track-a/browser/browser-*.csv`:

| Contexts | FCP ms | CLS | TBT ms | route change ms | scrub ms | playback cadence ms |
|---:|---:|---:|---:|---:|---:|---:|
| 1 | 156 | 0 | 18 | 60 | 4.2 | 1608 |
| 4 | 178 | 0 | 0 | 92 | 6.8 | 1604 |
| 8 | 665.5 | 0 | 110 | 170.5 | 9 | 1601 |
| 12 | 1,015 | 0 | 264 | 307 | 12.9 | 1600 |
| 16 | 1,157 | 0 | 265 | 321 | 12.8 | 1600 |
| 24 | 1,831 | 0 | 790 | 830 | 23.3 | 1600 |
| 32 | 2,623 | 0 | 840 | 1,320 | 29.4 | 1608 |
| 48 | 2,791 | 0 | 1,262 | 1,904 | 12.4 | 1590 |
| 64 | 670 | 0 | 1,472 | 3,145 | 11.6 | 1528 |

- **Maximum verified concurrent browser contexts on this host: 64**, every one completing with zero
  failures. CLS stayed exactly **0** at all nine points.
- Playback holds its 1,600 ms step cadence even at 64 contexts (last mean interval 1,528 ms) — no
  browser timer throttling under load.
- Quality degrades well before the count does: FCP crosses 1 s at 12 contexts and 2.6 s at 32. Treat
  ~8 contexts per laptop-class host as the point past which first paint becomes visible; 64 is a
  *did-not-crash* ceiling, not a smooth-US experience ceiling.
- 390×844 is lighter (FCP 148/186/431.5 ms at 1/4/8 contexts; TBT 0/0/50 ms).

### C — pipeline Bronze→Silver throughput

The consumer (single-threaded, `src/livelens/pipeline.py`) performs **three** SQLite commits per
event — the event itself (`silver.py:154`), the consumer heartbeat (`silver.py:82`) and the consumer
progress counter (`silver.py:100`) — on the projection's default rollback journal with
`synchronous=FULL` (`silver.py:17`), and commits the Kafka offset synchronously per message
(`consume_one`, `pipeline.py:227`, `asynchronous=False`). One such SQLite commit costs **7.10 ms**
on this disk, so the three of them are ~92% of the 26.15 ms/event the path measures
(`evidence/scalability/device/diagnosis/`, `reports/GNAR-74.md`). The Kafka offset commit is ~5% and
batching it changes nothing; per-event JSON-Schema validation is ~1.3%. Three flushes per event are
the wall, not the broker.

**Sustained drain** (preload a backlog, let it drain, divide) — the honest sustained number:

| Run | Events | Wall | Sustained inserts/s | Source |
|---|---:|---:|---:|---|
| drain 8k (completed) | 8,000 | 207.9 s | **38.5** | `track-bc/track-c_drain_8k.json` |
| independent re-run, 4,500 offered at 300/s (completed) | 4,500 | 115.7 s | **38.9** | `evidence/scalability/qa/` (this thread) |
| drain 20k (incomplete in 5 min) | 11,610 | 296.8 s | **39.0** | `track-bc/track-c_drain_20k.json` |

End-to-end latency at 300 events/s offered: p50 **54.2 s**, p95 **96.6 s**, p99 **100.5 s**
(`evidence/scalability/qa/c_300.json`) — the backlog grows because the consumer cannot keep up.

**Windowed "achieved"** (`stored_events / offer_seconds`, the number in `track-c_*eps.json`) is a
snapshot, not a sustained rate, and it is unreliable at short windows:

| Offered/s | requested | stored in window | windowed "achieved"/s |
|---:|---:|---:|---:|
| 100 | 3,000 | 2,366 | 78.9 |
| 500 | 10,000 | 1,356 | 67.8 |
| 1,000 | 20,000 | 1,849 | 92.4 |
| 5,000 | 60,000 | 2,799 | 233.2 |
| 10,000 | 90,000 | 1,587 | 176.3 |

Those windowed figures swing 4× with the same underlying system because they depend on the drain
window and SQLite warm-up; **the sustained drain figure (~38–39 events/s) is the reproducible one.**
An interim claim of "~148 events/s sustained" came from this windowed metric (2,225 stored over a 15 s
offer); it is **not reproducible as a sustained rate** — both the track's own 8k drain and this
thread's 4.5k drain land at ~38–39/s. See [Verification](#verification-what-was-reproduced).

Zero loss and zero duplication held on every completed drain (`missing_at_stop: 0`,
`duplicate_events: 0`); events not yet stored at stop remain in the Kafka topic as backlog, they are
not lost (`missing_note` in each result).

### D — bounded resilience

Four faults were injected deliberately, time-boxed and restored against the local stack
(`track-d_{broker,slow,outage}.json`; summarised in `reports/GNAR-70.md`):

| Fault | Duration | Behaviour | Outcome |
|---|---:|---|---|
| Broker failure/restart | 12 s | consumer stalls (stored frozen), producer buffers with **0 produce errors**; broker healthy ~10.3 s after restart, inserts resume within ~1 s | backlog drains, **no loss** |
| Slow consumer (`SIGSTOP`) | 12 s | inserts frozen; heartbeat ages past the 30 s stale threshold so `/health` degrades honestly; `SIGCONT` resumes | resume with **no duplicates** |
| Upstream outage (feed stopped) | 12 s | producer flat, consumer drains the existing backlog; feed resumes and catches up | caught up |
| Traffic spike | 100 concurrent requests | 8 served, 92×503 | graceful degradation, no crash |

A deliberate OOM/memory-pressure fault was **not run** — it risks OOM-killing the shared broker and is
unnecessary to establish the ceilings above.

### B — API throughput

The API applies a per-process `RequestBudget` (`src/livelens/api_limits.py`): capacity **120** burst,
refill **2/s**, `max_inflight` **8**, installed as middleware by default (`api.py:27`). Measured with a
fixed `api_load.py` (see [harness fixes](#harness-fixes)):

| Offered/s | Achieved attempted/s | ok/s | success | status mix | p95 ms (ok) | Source |
|---:|---:|---:|---:|---|---:|---|
| 2 | 2.08 | 1.13 | 54.2% | 13×200, 6×503, 3×429, 2 disconnect | 714 | `qa/api_2rps.json` |
| 20 | 20.08 | 2.0 | **10.0%** | 24×200, 216×429, 1 disconnect | 699 | `qa/api_20rps.json` |

Throughput pins at **~2.0 ok req/s** — exactly `refill_per_second = 2.0`. Above that the budget rejects
with `429` (rate) and `503` (inflight), so the API is throttled by its own budget long before the host
is stressed. This is the API's first bottleneck and it is a **design limit, not a hardware one**:
concurrency is capped at 8 in-flight per process regardless of core count.

## Maximum verified figures

| Quantity | Maximum verified | Conditions / caveat |
|---|---|---|
| Concurrent HTTP users, ≥99.9% success | **15,000** (99.947%) | warm, 4 generators, 96 client resets, no server 5xx |
| Concurrent HTTP users, p95 ≤ 300 ms | **4,000** (217.9 ms) | breaks at 5,000 (410 ms) |
| Server HTTP ceiling | **~12–14k req/s** | one `serve-dist.mjs` Node process pinning ≈1.1 core |
| Cold-delivery bandwidth | **~3.8 Gbit/s** | 152 kB gzip/visit, one process |
| Concurrent browser contexts | **64** (0 failures) | FCP ≥2.6 s by 32; smooth region ≈8 |
| Sustained pipeline throughput (Bronze→Silver) | **~38–39 events/s** | reproduced 3× on this host |
| API sustained throughput | **~2.0 ok req/s, 8 in-flight** | per-process `RequestBudget`; design limit |

## Where the generator or host was the limit

- **Single-process HTTP generator** saturates above ~10.8k req/s (generator 98–113% of a core); the
  four-process series is required to reach the server wall.
- **Four-process generator** at the high end runs 194–270% CPU across four processes (≈50–67% each)
  while the *server* pins at 109–120% of **one** core. So at ≥5,000 users the **server's single
  process**, not the generator, is the limit — but note the host has 8 threads, so the server is a
  one-core bottleneck on a multi-core box.
- **Pipeline:** the producer generates at >1,500 events/s into Kafka without trouble; the single
  Silver consumer is the limit at ~38/s. The bottleneck is application code — three durable SQLite
  commits per event on a rollback journal — not the broker and not the Kafka offset commit
  (`reports/GNAR-74.md`).
- **Host is shared.** Ambient load from other crew stacks was 27–44% of the host throughout; absolute
  throughput on a quiet host would be higher. Browser contexts share one GPU/CPU with no isolation.

## Verification (what was reproduced)

Independently re-run by this thread against a locally built bundle and its own isolated broker
(`gnar71ls`, port 19293), not against the other tracks' processes:

| Claim | Track figure | Independent re-run | Verdict |
|---|---|---|---|
| Frontend HTTP at low concurrency | warm series 11.7k–13.9k req/s | 10 users → 3,382.7 req/s, 100%, p95 5.51 ms, generator-bound (116% core) | reproduced in shape (generator-limited at low concurrency) |
| Browser concurrency | FCP 178 ms @ 4 contexts | 4 contexts → load 412.9 ms p50, 0 errors, title rendered | reproduced (no failures) |
| Pipeline sustained | drain 38.5/s | 4,500 events fully drained in 115.7 s = **38.9/s** | **reproduced** |
| Pipeline "148/s" | 148 events/s sustained | not observed in two full-drain runs (36/s, 38.9/s) | **not reproduced** — windowed artifact |
| API load | (track runs recorded 0 requests) | after harness fix: 2.0 ok/s, 429/503 beyond | track harness was broken; corrected and reproduced |

## Harness fixes

- `scripts/load/api_load.py` recorded **0 requests** on every run: worker threads called
  `jobs.get_nowait()` and exited on the empty queue *before* the feeder thread added any work. Fixed to
  block on `jobs.get(timeout=…)` with a `None` sentinel and to start draining only after the feeder
  finishes. All API numbers above are from the fixed harness; the raw pre-fix files
  (`track-bc/track-b_1rps.json` etc., `requests_attempted: 0`) are kept as evidence of the bug.
- `pipeline_bench.py`'s `achieved_events_per_sec` (= `stored / offer_seconds`) is a windowed snapshot
  and reads high on short, undrained runs. The reliable fields are `drain_events_per_sec` /
  `sustained_inserts_per_sec` from a completed drain; this document uses those.

## Charts

- [`scalability/http-throughput-vu.svg`](scalability/http-throughput-vu.svg) — req/s vs users (warm/cold/single-proc)
- [`scalability/http-p95-vu.svg`](scalability/http-p95-vu.svg) — p95 vs users
- [`scalability/browser-fcp-contexts.svg`](scalability/browser-fcp-contexts.svg) — FCP vs browser contexts
- [`scalability/pipeline-throughput.svg`](scalability/pipeline-throughput.svg) — windowed achieved vs offered
- [`scalability/pipeline-drain.svg`](scalability/pipeline-drain.svg) — sustained drain trajectories (the real ceiling)

Regenerate with `python3 docs/scalability/make_charts.py`.
