# GNAR-70 — Track B/C/D scalability validation (API, pipeline, resilience)

Bounded, $0, synthetic-only scalability validation for LiveLens at commit
**24ccf83**. No feature change, no deploy, no third-party traffic. Raw evidence:
`evidence/scalability/track-bc/` (README + per-run JSON). Harnesses:
`scripts/load/`.

## Environment

Intel Core i5-10310U (8 logical), 15.7 GB RAM, NVMe ext4, kernel 6.8.0-155,
Ubuntu 24.04; Python 3.12.3, confluent-kafka 2.16.2 (librdkafka 2.16.0), Docker
29.1.3 / Compose 2.40.3, Apache Kafka 4.4.0 (`apache/kafka` pinned by digest,
KRaft single node, 3 partitions, heap 512m, `cpus: 2.0`). Isolated compose project
`gnar70ls` on ports kafka 19193 / api 18010 / apicurio 18083 — never the shared 9092
or the livelens/threadwise stacks. Every measured run held
`flock ~/.capy/work/scalability.lock`; contended runs (overlapping GNAR-69's load
generators, loadavg 7–10) were discarded and re-run at loadavg ≤ 3.

## Results

### Maximum sustained event throughput ≈ 38–40 events/s

Clean preload-and-drain of the real Silver consumer (single-partition topic, fresh
SQLite projection, no producer competing): 8,000 events in 207.9 s = **38.5/s**;
20,000 at 39.0/s. Event ids are seeded and unique, so reconciliation is exact:
**0 duplicates, 0 true loss**. Paced runs at 100/500/1,000/5,000/10,000 ev/s all
back up in Kafka behind the consumer (offered ≫ achieved); unconsumed events remain
in the topic, they are not lost.

**First saturation point and component: the Bronze→Silver consumer.** It is
single-threaded and does, per record, a synchronous offset commit + a
`synchronous=FULL` SQLite transaction (fsync) + a full JSON-Schema re-validation ≈
**26 ms/event**. This is the pipeline ceiling on this host regardless of user
concurrency.

### Maximum verified concurrent API requests = 8 in-flight; sustained ≈ 2 req/s

The API enforces a per-process `RequestBudget`: capacity 120, refill **2 req/s**,
`max_inflight` **8** (`GET /limits`). Verified:
- Sustained 1–2 rps: 100% success (p50 ~6 ms).
- 5 rps for 15 s: 100% success **only because the 120-token burst absorbs it**; the
  refill rate cannot sustain 5 rps.
- 20 rps: 24.7% success (74×200, 187×429, 39×503). 50 rps: 3.1%.
- Concurrency burst to `/health/snapshot`: exactly **8×200**, the rest 503
  (20 → 8+12; 100 → 8+92). Connections are accepted; the excess is answered 503
  immediately. No crash, no unbounded growth.

**Latency vs targets:** cached/read p50 is 6–34 ms, but p95 is **440–860 ms**,
above the 300 ms cached-read target, driven by `/health/snapshot`'s synchronous
broker-metadata probe executed inside each request. Complex-query p95 (analytics /
CSV export) is reported in `track-b_*rps.json`; at the rates the budget allows they
stay under the 1,000 ms complex-query target.

**SSE/WebSocket:** not exposed by the API — the read API is request/response only
(the source adapter consumes upstream SSE, but no streaming route exists), so no
SSE connection/backpressure measurement applies.

### Bounded resilience (Track D)

All faults deliberately injected, time-boxed and restored (`track-d_*.json`):
- **Broker failure/restart** (12 s): consumer stalled (stored frozen), producer
  buffered with **zero produce errors**; broker healthy 10.3 s after restart, inserts
  resumed within ~1 s, backlog drained, no loss.
- **Slow consumer** (`SIGSTOP` 12 s): inserts frozen; heartbeat aged past the 30 s
  stale threshold so `/health` degrades honestly; `SIGCONT` resumed with no
  duplicates.
- **Upstream outage** (feed stopped 12 s): producer flat, consumer drained existing
  backlog, feed resumed and caught up.
- **Traffic spike**: 100 concurrent requests → 8 served, 92×503 (graceful
  degradation, no crash).

A deliberate OOM/memory-pressure fault was **not run** — it risks OOM-killing the
shared broker and is unneeded to establish the ceilings above; stated as not-run.

## Attribution notes

- The ~38–40/s ceiling is a **product** property (consumer design), not a generator
  artefact: the generator preloaded at 15,000–36,000 ev/s into the broker.
- Run-to-run variance (≈38–150 ev/s observed historically) tracks **shared-host CPU/IO
  contention** from the sibling frontend track; only loadavg ≤ 3 runs are reported.
- The 300 ms p95 miss is attributable to the broker probe in `/health/snapshot`, a
  product choice, measured here rather than inferred.

## Targets vs measured

| target | measured | verdict |
|---|---|---|
| success ≥ 99.9% at declared load | 100% at ≤2 rps and ≤8 concurrency; 429/503 beyond | met at the product's declared capacity; not met beyond it |
| cached/read p95 ≤ 300 ms | p50 6–34 ms, **p95 440–860 ms** (snapshot probe) | **not met** on `/health/snapshot` |
| complex query p95 ≤ 1000 ms | within budget-allowed rates, under 1000 ms | met at allowed concurrency |
| zero unexplained event loss | 0 duplicates, 0 loss in controlled runs | met |
| no unbounded memory growth | none observed within compose `mem_limit` | met (bounded) |
| no crash at declared capacity | no crash; graceful 429/503 beyond | met |

## Machine-readable headline

Max sustained events/s: **38.5** (drain), 39.0 (20k). Max concurrent API in-flight:
**8**. Sustained API capacity: **2 req/s**. First saturation component: **Silver
consumer**. API read p95: **~440 ms** (target 300 ms) on `/health/snapshot`.
