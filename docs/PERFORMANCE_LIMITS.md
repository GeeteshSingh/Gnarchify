# Performance limits and acceptance verdicts

Companion to [`SCALABILITY.md`](SCALABILITY.md). That document reports method, environment and measured
result tables; this one records **per-track limits, the first bottleneck of each, a target-by-target
verdict, and — most importantly — what these local numbers do not say about production.**

All measurements are from commit `24ccf83` on one laptop (`opstree-Latitude-3410`, Intel i5-10310U,
4C/8T, 15.7 GB RAM). Raw evidence under `evidence/scalability/`; see `SCALABILITY.md` for the full
tables.

## Per-track limits and first bottleneck

| Track | Measured limit on this host | First bottleneck | Evidence |
|---|---|---|---|
| A — frontend HTTP | ~12–14k req/s; 15,000 users at 99.947% success; p95 ≤300 ms to 4,000 users | One `serve-dist.mjs` Node process pinning ≈1.1 core (server, not generator, once 4 generators run) | `track-a/http/http-warm-p4.csv` |
| A — cold delivery | ~3.3–3.8 Gbit/s | Bytes per visit (152 kB gzip) ÷ link, then the same one-core server | `track-a/http/http-cold-p4.csv`, `asset-delivery.json` |
| A — browser | 64 concurrent contexts, 0 failures; smooth only to ~8 (FCP ≥2.6 s at 32) | Shared CPU/GPU with no per-context isolation | `track-a/browser/browser-*.csv` |
| C — pipeline | ~38–39 events/s sustained | Single-threaded Silver consumer: **three** synchronous SQLite commits per event (event, heartbeat, progress) on the default rollback journal with `synchronous=FULL`; the Kafka offset commit is ~5% of the cost and batching it changes nothing. Measured decomposition: `reports/GNAR-74.md`, `evidence/scalability/device/diagnosis/` | `track-bc/track-c_drain_8k.json`, `track-c_drain_20k.json`, `qa/c_300.json` |
| B — API | ~2.0 ok req/s, 8 in-flight per process | `RequestBudget` in application code (capacity 120, refill 2/s, max_inflight 8) — a **design limit**, not hardware | `qa/api_2rps.json`, `qa/api_20rps.json`, `src/livelens/api_limits.py` |

The API and pipeline limits are **application-design limits that would move with a code change**
(batching commits, raising/ externalising the budget). The frontend HTTP and browser limits are
**single-process / single-host limits** that move with horizontal scale-out, not with tuning one box.

## Target-by-target verdicts

Targets come from the track briefs and `docs/MASTER_SPEC.md` §10; they are targets, not results.

| Target | Measured result | Verdict |
|---|---|---|
| HTTP success ≥ 99.9% at declared supported load | 100% to 10,000 users; **99.947% at 15,000** | **Met** (declared supported load taken as 2,000–4,000) |
| Cached/read p95 ≤ 300 ms | 217.9 ms at 4,000 users; 410 ms at 5,000 | **Met to 4,000 users; not met at ≥5,000** |
| Complex query p95 ≤ 1,000 ms (API) | API ok-request p95 699–714 ms, but the API rejects most load with 429/503 beyond ~2 req/s | **Partially met** — latency of the requests it answers is <1 s, but throughput is budget-capped and most offered load is rejected |
| Zero unexplained event loss (controlled) | Every completed drain: `missing_at_stop: 0`, `duplicate_events: 0`; undrained events remain as broker backlog, not lost | **Met** (controlled synthetic scope) |
| No unbounded memory growth | Frontend server RSS plateaus at ~243 MB across two 15,000-user runs (56 kB drift over 181k+ requests) | **Met** |
| No crash at declared capacity | Server and consumer stable at all measured steps; no server 5xx at 15,000 users | **Met** |
| Graceful degradation beyond capacity | HTTP: flat throughput, rising latency, 99.947% + client resets at 15,000. API: `429`/`503` instead of collapse | **Met** |
| Pipeline maximum sustained throughput | ~38–39 events/s (reproduced 3×) | **Measured** (no fixed numeric AC; reported as fact) |
| Track D — bounded resilience (broker failure/restart, slow consumer, upstream outage, traffic spike) | Broker down 12 s → zero produce errors, healthy ~10.3 s after restart, inserts resumed ~1 s, backlog drained, no loss; `SIGSTOP` 12 s → inserts frozen, `/health` degrades honestly, `SIGCONT` resumes with **no duplicates**; upstream outage 12 s → producer flat, consumer drains, feed catches up; 100-request spike → 8 served, 92×503, no crash | **Met** — deliberate faults injected and restored, no loss/duplication (`evidence/scalability/track-bc/track-d_{broker,slow,outage}.json`; `reports/GNAR-70.md`) |

### Not attempted, with reason

- **Memory-pressure / OOM fault (Track D).** Deliberately not run: it risks OOM-killing the shared
  Kafka broker and is unnecessary to establish the ceilings above. The other four resilience faults
  (broker failure/restart, slow consumer, upstream outage, traffic spike) **were** run and are recorded
  in `track-d_*.json`. Stated as not-run rather than inferred.
- **API load as originally produced by the backend track** recorded 0 requests (the harness workers
  exited before the feeder populated the queue). It was corrected by this thread and re-run; the API
  numbers in this document are from the working harness, not the broken track runs.

## Explicit limitations — what these numbers do **not** say

1. **They are one laptop, not a server.** A low-power U-series i5 with 8 threads and shared ambient
   load is not a production host. Absolute req/s and events/s are floors, not ceilings.
2. **The HTTP "server" is a reference local static server, not a CDN.** `serve-dist.mjs` serves from
   memory with no TLS and no edge. It is a *lower bound* on what a real static host does — but the
   ~12–14k req/s wall is **one Node process on one core**, which says nothing about Cloudflare Pages'
   edge capacity.
3. **Warm ≠ cold.** Warm numbers are `304` revalidations of an already-cached bundle (5–7 Mbit/s);
   cold numbers carry the full 152 kB gzip per visit (3.3–3.8 Gbit/s). Do not quote a warm req/s figure
   as a bandwidth or cold-start capacity.
4. **Pipeline and API figures are synthetic / local.** Events are generated by
   `scripts/load/synth_events.py`; the broker, API and consumer are the local containers. Real source
   feeds, real payload shapes and real burst patterns are not represented.
5. **No extrapolation to 10k / 50k / 100k concurrent users as a capacity claim.** The brief forbids it
   and the data does not support it. The measured region ends at 15,000 closed-loop HTTP users and 64
   browser contexts on one laptop. Statements like "supports N users" for the product are **not** made
   here.
6. **Browser concurrency is not HTTP concurrency.** 64 browser contexts rendering a page is a
   different workload from 15,000 HTTP virtual users; the two are reported separately and must not be
   combined into one "users" figure.
7. **Latency is the distribution at the measured step, not a guarantee.** p95 at 5,000 users is 410 ms
   warm on this host; it will differ on other hardware and under different ambient load.
8. **Nothing here reflects the deployed public site.** The public host serves the static bundle plus
   three replay JSON artifacts; the API, pipeline and broker are local-only and are **not** part of the
   public deployment. API and pipeline limits are relevant to the local Engineering Workspace, not to
   the public site's capacity.

## Bottom line

On a single 4-core laptop at commit `24ccf83`, with the production bundle served locally: the static
frontend sustains ~12–14k req/s from one server process and holds ≥99.9% success to 15,000 concurrent
HTTP users (p95 ≤300 ms only to 4,000); real Chromium holds 64 concurrent contexts without failure but
degrades visibly past ~8; the pipeline Bronze→Silver consumer sustains **~38–39 events/s** before the
broker backlog grows (no loss); and the API serves **~2 requests/s per process** by its own
`RequestBudget` design. Scaling past these requires **architectural** changes — horizontal static
hosting/CDN, multiple API processes behind a pool with a shared or lifted budget, batching the
consumer's durable commits, and consumer parallelism with more partitions — not tuning this box. Those
changes, tied to each measured bottleneck, are in [`ARCHITECTURE_SCALE.md`](ARCHITECTURE_SCALE.md).
