# Track B/C/D — API, pipeline and resilience scalability evidence

All data here is **synthetic and local**. No request left this host: the pipeline
events are fabricated by `scripts/load/synth_events.py`, the API is the product's
own read-only FastAPI app served on `127.0.0.1:18010`, and the broker is the
project's Apache Kafka image on `127.0.0.1:19193`. Wikimedia, USGS and every other
third party were never contacted. Synthetic events are labelled
`synthetic://scalability/gnar-70` in `producer.endpoint`.

## Environment (recorded per run below)

| | |
|---|---|
| Device | opstree-Latitude-3410 |
| CPU | Intel Core i5-10310U @ 1.70 GHz, 8 logical (4C/8T) |
| RAM | 15,752 MB total |
| Disk | /dev/nvme0n1p2, 457 GB (188 GB free) |
| Kernel | 6.8.0-155-generic, Ubuntu 24.04 |
| Python | 3.12.3 (project `.venv`) |
| confluent-kafka | 2.16.2 (librdkafka 2.16.0) |
| Kafka | `apache/kafka:4.4.0@sha256:833b867a…` (KRaft single node, 3 partitions, heap 512m, `cpus: 2.0`) |
| Docker | 29.1.3, Compose 2.40.3 |
| Commit | 24ccf83 |
| Isolation | compose project `gnar70ls`, ports kafka 19193 / api 18010 / apicurio 18083; never the shared 9092 or the livelens/threadwise stacks |

**Run discipline.** Every measured run was wrapped in `flock ~/.capy/work/scalability.lock`
so it never overlapped the sibling frontend track. `/proc/loadavg` is captured in
the drain results. Early runs overlapped GNAR-69's load generators (loadavg 7–10)
and were discarded; the numbers below were taken at loadavg ≤ 3.

## Track C — pipeline throughput

Method: preload a single-partition topic with N contract-valid, admission-checked
synthetic events, then time the real `livelens consumer` draining a fresh SQLite
projection with no producer competing (`drain_bench.py`). Event ids are seeded and
unique, so reconciliation is exact: `stored` vs `produced` gives lost/duplicate
counts. Paced runs (`pipeline_bench.py`) offer a fixed rate and record backlog.

| offered ev/s | produced | stored (at stop) | sustained inserts/s | duplicates |
|---|---|---|---|---|
| 100 | 3,000 | 2,366 | ~39 (from drain) | 0 |
| 500 | 10,000 | 1,356 | ~39 | 0 |
| 1,000 | 20,000 | 1,849 | ~39 | 0 |
| 5,000 | 60,000 | 2,799 | ~39 | 0 |
| 10,000 | 90,000 | 1,587 | ~39 | 0 |

Clean preload-drain (no producer competing):

| events | drain seconds | sustained inserts/s | completed |
|---|---|---|---|
| 8,000 | 207.9 | **38.5** | yes |
| 20,000 | 301.8 (partial) | 39.0 | no (60 s cap) |

**Maximum sustained event throughput ≈ 38–40 events/s.** The first saturated
component is the Silver consumer: single-threaded, one record per transaction,
`synchronous=FULL` SQLite fsync + synchronous per-message offset commit + full
JSON-Schema re-validation ≈ 26 ms/event. Beyond ~40 ev/s the backlog grows in
Kafka; nothing is lost (unconsumed events remain in the topic) and nothing is
duplicated (idempotent `event_id`).

End-to-end latency at saturated load is therefore dominated by queue time and is
reported in the paced-run JSON (`latency_ms`), not as a product latency figure.

## Track B — API under load

Product budget observed (`GET /limits`): capacity 120, refill **2 req/s**,
max_inflight **8**, per process. Route mix ≈95% reads over health/snapshot,
sources, explore tiers/silver/bronze pagination, classification, metrics windows,
v3 data-quality/lineage, health; ≈5% heavy analytics (multi-window, anomalies,
CSV export). Seeded projection: 11,761 events with display fields.

| offered rps | concurrency | requests | success | 200 | 429 | 503 | ok p50 | ok p95 |
|---|---|---|---|---|---|---|---|---|
| 1 | 4 | 15 | 100% | 15 | 0 | 0 | 6 ms | 452 ms |
| 2 | 8 | 30 | 100% | 30 | 0 | 0 | 6 ms | 442 ms |
| 5 | 16 | 75 | 100% | 75 | 0 | 0 | 29 ms | 859 ms |
| 20 | 32 | 300 | 24.7% | 74 | 187 | 39 | 34 ms | 3,174 ms |
| 50 | 64 | 750 | 3.1% | 23 | 727 | 0 | 6 ms | 774 ms |

The 5 rps run succeeds only because the 120-token burst absorbs 75 requests; the
refill rate (2/s) cannot sustain 5 rps. Sustained capacity is ~2 req/s; beyond it
the budget answers 429 (rate) and 503 (8 in-flight) and never crashes.

Concurrency ceiling (simultaneous `GET /health/snapshot`):

| offered concurrent | 200 | 503 |
|---|---|---|
| 8 | 8 | 0 |
| 20 | 8 | 12 |
| 100 | 8 | 92 |

**Maximum verified concurrent API requests = 8 in-flight** (product-enforced by
`RequestBudget.max_inflight`); the server accepts the TCP connection and returns
503 immediately for the excess. p95 of successful reads is ~440–860 ms, above the
300 ms cached-read target, driven by `/health/snapshot`'s synchronous broker
metadata probe inside each request.

SSE / WebSocket: **not exposed by the API** (no streaming route exists; the source
adapter consumes upstream SSE, but the read API is request/response only). No SSE
connection-handling or backpressure measurement applies.

## Track D — bounded resilience

Deliberate, time-boxed fault injections against the running local stack, then
restored (`phased_bench.py`, `failure_inject.sh`). Per-file detail in
`track-d_*.json` (timeline, produced/stored, error counters, recovery).

| scenario | injection | observed behaviour | recovery |
|---|---|---|---|
| broker failure | `docker stop gnar70ls-kafka` for 12 s during a 100 ev/s feed | consumer stalled (stored frozen at 440); producer buffered, `produced_ok` flat, **zero produce errors** (no data dropped) | broker healthy 10.3 s after restart; inserts resumed within ~1 s; backlog drained, no loss |
| slow consumer | `SIGSTOP` the consumer for 12 s | inserts frozen; consumer heartbeat aged past `CONSUMER_STALE_SECONDS` (30 s) so `/health` would report `degraded`; producer kept accepting into Kafka | `SIGCONT` resumed cleanly; stored jumped from ~439 to full backlog, no duplicates |
| upstream outage | stop feeding (synthetic source) for 12 s | `produced_ok` flat during the window; consumer kept draining existing backlog | feed resumed and caught up; no loss |

Bounded by design: each fault is time-boxed and restored. Container memory limits
are enforced by compose (`kafka mem_limit 1280m`); no unbounded memory growth and
no crashes were observed at these rates. A true memory-pressure fault (filling the
container limit) was **not run**: it risks OOM-killing the shared broker mid-run and
is not needed to characterise the ceilings above — recorded here as not-run rather
than implied.

## Files

- `track-c_*eps.json` — paced offered-rate runs (offered vs achieved, backlog, latency).
- `track-c_drain_*.json` — clean preload-drain capacity with loadavg and trajectory.
- `track-b_*rps.json` — API load per rate (status counts, per-second buckets, latency).
- `track-b_burst_*.json` — concurrency ceiling probes.
- `track-d_*.json` — resilience scenarios.

## Reproduce

```
scripts/load/stack.sh up                 # isolated broker on 127.0.0.1:19193
flock ~/.capy/work/scalability.lock \
  .venv/bin/python scripts/load/drain_bench.py --count 8000 --out /tmp/d.json
.venv/bin/uvicorn livelens.api:app --port 18010        # against a seeded LIVELENS_DB
flock ~/.capy/work/scalability.lock \
  .venv/bin/python scripts/load/api_load.py --rate 20 --duration 15 --concurrency 32 --out /tmp/b.json
```
