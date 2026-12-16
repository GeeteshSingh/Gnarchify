# GNAR-71 — Scalability validation: independent QA, consolidation, limits

## Outcome

Independent QA of the GNAR-69 (frontend) and GNAR-70 (backend/pipeline) scalability runs at `main`
`24ccf83`, plus consolidation into two engineering documents with numbers attached to raw files, five
charts, and an architecture note for 10k/50k/100k. Zero cost; no product change; no deploy.

**Branch** `GNAR-71-scalability-qa` (off `24ccf83`, merged `origin/main` `6c28103` #58 to resolve).
**PR** GeeteshSingh/Gnarchify#61.

### Verified by independent re-run (this thread, own isolated broker, own build)

| Claim | Track figure | Independent re-run | Verdict |
|---|---|---|---|
| Frontend HTTP, low concurrency | warm 11.7k–13.9k req/s | 10 users → **3,382.7 req/s**, 100%, p95 5.51 ms; generator 116% of one core | shape reproduced (generator-bound at low concurrency) |
| Browser concurrency | FCP 178 ms @ 4 contexts | 4 contexts → load **412.9 ms** p50, **0 errors**, title rendered | reproduced |
| Pipeline sustained | drain 38.5 ev/s | 4,500 events fully drained in 115.7 s = **38.9 ev/s**, p50 latency 54.2 s | **reproduced** |
| Pipeline "148 ev/s sustained" | 148 ev/s | two full-drain runs: 36 /s and 38.9 /s | **NOT reproducible — windowed `stored/offer` artifact** |
| API load | (track recorded 0 requests) | after harness fix: **~2.0 ok req/s**, 429/503 beyond | corrected & reproduced |

### Consolidated maximums (one laptop, bundle served locally)

- **Frontend HTTP:** 100% success to 10,000 warm users; 99.947% at 15,000 (96 client resets, no server
  5xx); p95 ≤ 300 ms only to 4,000 users. One `serve-dist.mjs` Node process pins ≈1.1 core → ~12–14k
  req/s wall.
- **Cold delivery:** ~3.3–3.8 Gbit/s, ~9–10k req/s (152 kB gzip/visit).
- **Browser:** 64 concurrent Chromium contexts, 0 failures, CLS 0 everywhere; smooth region ≈8 (FCP
  ≥2.6 s by 32).
- **Pipeline Bronze→Silver:** **~38–39 events/s** sustained (reproduced 3×), zero loss/dup on completed
  drains; first bottleneck = per-message synchronous Kafka commit + SQLite `synchronous=FULL` + per-row
  schema validation in the single Silver consumer.
- **API:** **~2.0 ok req/s, 8 in-flight per process**, from the per-process `RequestBudget`
  (`api_limits.py`: capacity 120, refill 2/s, max_inflight 8) — a **design limit, not hardware**.

### Divergences and corrections

1. **"~148 events/s sustained" is not a sustained rate.** It came from `stored_events / offer_seconds`
   over a 15 s window. The track's own 8k drain (38.5/s), the 20k drain (39.0/s) and my 4.5k drain
   (38.9/s) all agree at ~38–39/s. Corrected in the docs; windowed metric flagged as a snapshot.
2. **`scripts/load/api_load.py` recorded 0 requests on every run** — workers called `jobs.get_nowait()`
   and exited before the feeder populated the queue. Fixed to block on `jobs.get(timeout=…)` with a
   `None` sentinel; pre-fix files kept as evidence of the bug.
3. **Track B's 0-request API runs were also against a down API**, but the fix is required regardless.

### Track D — bounded resilience (merged via #62)

Track D was completed by GNAR-70 and merged in #62 (`ac950d4`); this consolidation now reflects it:
broker failure/restart (12 s) → 0 produce errors, healthy ~10.3 s after restart, inserts resume ~1 s,
backlog drains, no loss; slow consumer `SIGSTOP` (12 s) → `/health` degrades honestly, resumes with no
duplicates; upstream outage (12 s) → producer flat, consumer drains, feed catches up; 100-request spike
→ 8 served, 92×503, no crash. A deliberate OOM/memory-pressure fault was **not run** (risks OOM-killing
the shared broker). Evidence `evidence/scalability/track-bc/track-d_{broker,slow,outage}.json`,
summary `reports/GNAR-70.md`.

## PR

GeeteshSingh/Gnarchify#61 — docs (`docs/SCALABILITY.md`, `docs/PERFORMANCE_LIMITS.md`,
`docs/ARCHITECTURE_SCALE.md`), charts (`docs/scalability/`, generator `make_charts.py`), evidence
(`evidence/scalability/`), harnesses (`frontend/scripts/load/`, `scripts/load/`). Not merged, not
deployed. Waits on CI green incl. RELEASE_GATE.

## Files written (this thread)

- `docs/SCALABILITY.md`, `docs/PERFORMANCE_LIMITS.md`, `docs/ARCHITECTURE_SCALE.md`
- `docs/scalability/make_charts.py`, `docs/scalability/{http-throughput-vu,http-p95-vu,browser-fcp-contexts,pipeline-throughput,pipeline-drain}.svg`
- `docs/EVIDENCE.md` (index), `docs/BACKLOG.md` (OPS-71 row)
- `evidence/scalability/track-a/**`, `evidence/scalability/track-bc/**` (copied from the tracks)
- `evidence/scalability/qa/{c_300,http_10,browser_4,api_2rps,api_20rps}.json` (independent re-runs)
- `frontend/scripts/load/*.mjs`, `scripts/load/*.py|sh` (committed harnesses; `api_load.py` fixed)
- `reports/GNAR-71.md` (this file, in repo and on the Captain drive)

## Needs

Nothing blocking. Merge of #61 waits on the person (CI green + review).

## Cost

$0. All work on the paired device with free model; no paid service, no third party traffic.

## Lesson

A throughput number is only as good as its denominator. `stored / offer_seconds` on a bounded,
never-fully-drained window reads high by ~4× and looks like a capacity claim; only a completed drain
(or a steady-state slope) is a sustained rate. And a load harness that reports "0 requests, 0% success"
must be treated as a broken measurement, not a capacity result — the first thing to check is whether it
issued any requests at all.
