# Scaling to 10k / 50k / 100k concurrent users — what must change and why

This note converts the measured bottlenecks in [`SCALABILITY.md`](SCALABILITY.md) and
[`PERFORMANCE_LIMITS.md`](PERFORMANCE_LIMITS.md) into the architectural changes needed to reach higher
concurrency. **It is not a capacity claim.** The measurements stop at 15,000 closed-loop HTTP users, 64
browser contexts, ~38 events/s and ~2 API req/s on one laptop; the numbers below are the observed
bottlenecks those runs exposed, and each recommendation names the specific measured limit it removes.
No recommendation is a wish-list item: each exists because a component was observed saturating.

The three user scales are grouped because the *work* is different, not because the same fix serves
all three:

- **10k concurrent users** — mostly anonymous reading of a static shell plus a small read API.
- **50k** — the same, with meaningful read-cache pressure and the API no longer fitting one process.
- **100k** — streaming/event fan-out and the write path (if the operational workspace is ever exposed)
  become the constraint, not static bytes.

## 1. Static hosting + immutable asset caching  → removes the "one Node process" HTTP wall

**Measured bottleneck.** `serve-dist.mjs` (a single Node process) pins ≈1.1–1.2 cores and flattens at
~12–14k req/s while success stays ≥99.9% to 15,000 users (`track-a/http/http-warm-p4.csv`). Cold
delivery is limited by 152 kB gzip per visit (`asset-delivery.json`).

**What to change.**

- Serve the bundle from an **edge static host / CDN** (the project already deploys to Cloudflare
  Pages), so req/s is bounded by edge capacity, not one origin process. This is the direct fix for the
  one-core wall: it multiplies the origin by the number of edges.
- The reference server's measured header is `cache-control: public, max-age=0, must-revalidate` with a
  strong ETag (`asset-delivery.json`). The **hashed** assets (`index-BFY06bYn.js`,
  `index-Czq9WB3s.css`) are content-addressed and can be served `immutable, max-age=31536000`; only
  `index.html` needs revalidation. That converts the warm path in the measurement (304s, 5–7 Mbit/s)
  into a zero-request cache hit at the edge and removes the 152 kB/visit cost from the origin entirely.
- Keep the hashed-filename build so immutable caching is safe (it already is — Vite emits content
  hashes).

**Why it is enough for 10k anonymous users.** 10k users loading a 152 kB page a few times a minute is
well within edge capacity; the measured origin limit only matters if every request reaches one origin.

## 2. API horizontal scaling + a shared/pooled request budget  → removes the ~2 req/s API cap

**Measured bottleneck.** `RequestBudget` (`src/livelens/api_limits.py`) caps each process at capacity
120, refill **2/s**, `max_inflight` **8**. Measured throughput pinned at **~2.0 ok req/s**, with 429/503
beyond (`qa/api_2rps.json`, `qa/api_20rps.json`). This is a **design limit in application code**, not
the host.

**What to change.**

- The per-process budget must become a **shared** budget across a pool (a Redis token bucket or an
  edge/gateway rate limiter) instead of `N` independent 2/s buckets that also cannot coordinate
  in-flight limits. As written, adding processes multiplies the burst but each still allows only 8
  in-flight, and the effective per-client limit is invisible to a load balancer.
- Run the read API as **multiple stateless processes behind a load balancer** with a connection pool
  to SQLite/Postgres; the budget, not the process, becomes the throttle.
- Make the budget **configurable per deployment** (it is hard-coded defaults) so a real deployment can
  set limits appropriate to its pool rather than 2 req/s.

**Scale mapping.** At 10k users with a read-heavy 95/5 mix, a pooled API only needs to serve the cache
misses (most reads are cacheable). At 50k the pool plus the cache below is required, because 2 req/s ×
any number of badly-configured processes cannot reach the offered rate.

## 3. Read caching  → removes repeated read-API and DB pressure

**Measured bottleneck.** The API's read routes (`/sources`, `/explore/silver?limit=50`, analytics
windows, `/classification`) each hit SQLite per request; the budget masks how much DB work is repeated.

**What to change.**

- Put a **read cache** (in-process with short TTL, or Redis) in front of the read endpoints; the data
  is append-only and read-mostly. Cache keys are the query + cursor, invalidated by ingest watermark.
- Combine with #2: cache hits never consume DB connections or the DB's single writer, so the pooled
  API serves far more than its DB round-trips would allow.

**Tie to evidence.** The pipeline writes at only ~38/s, so read data is effectively static between
ingest ticks — an ideal cache target; this is why caching belongs before any DB replica work.

## 4. Kafka partitioning + consumer parallelism  → raises the ~38 events/s pipeline ceiling

**Measured bottleneck.** The single Silver consumer sustains **~38–39 events/s** (three independent
drains: 38.5, 38.9, 39.0 — `track-c_drain_8k.json`, `qa/c_300.json`, `track-c_drain_20k.json`). The
cost decomposition measured afterwards (`reports/GNAR-74.md`,
`evidence/scalability/device/diagnosis/`) puts ~92% of the 26.15 ms/event on **three** SQLite
commits per event — the event plus the heartbeat and progress counters — at ~7.1 ms each on the
default rollback journal with `synchronous=FULL`. The synchronous Kafka offset commit
(`pipeline.py:227`) is ~5% and batching it changes nothing; per-event schema validation is ~1.3%.

**What to change, in order of leverage.**

- **Batch before scaling out.** Group offsets and DB writes into transactions (commit every K messages
  or T ms; `synchronous=NORMAL` or WAL with periodic checkpoint) — this attacks the per-event flush
  cost that the measurement identifies as the wall. This alone can move throughput by an order of
  magnitude before any partitioning.
- **Partition the Bronze topic** and run **one consumer per partition in a consumer group**; the
  current `partition: 0` single-partition design (`track-c_*.json`) is why parallelism is impossible
  today. More partitions → more consumers → linear-ish scale of the Silver stage, bounded by the DB
  writer.
- Because Silver writes are the shared bottleneck, shard the store by `source_id` (the schema already
  carries `source_id`) or move to a store that tolerates concurrent writers (Postgres) before adding
  consumers beyond the write capacity.

**Scale mapping.** 100k *events/s* of ingestion is a different target from 100k *users*; the pipeline
limit only binds if the operational workspace is exposed and fed at that volume. Today it is local-only
(`PERFORMANCE_LIMITS.md` limitation 8).

## 5. Database replicas / pagination  → removes the single-writer and full-scan limits

**Measured bottleneck.** SQLite is single-writer with `synchronous=FULL`; the Data Explorer reads and
the consumer writes share it. Pagination exists (`/explore/*?limit=`) but the DB cannot serve many
concurrent readers alongside the writer.

**What to change.**

- Move reads to **replicas** (or a read-optimised copy) once the API is pooled, so pagination reads do
  not contend with the ingest writer.
- Keep cursor/keyset pagination (already in the contract) so large tables are never scanned offset-wise;
  this keeps read p95 flat as the table grows.
- This is only justified once #2–#4 are in place and DB read contention is actually observed — until
  then it is speculative.

## 6. SSE / event fan-out  → bounds per-connection memory and broadcast cost

**Measured state.** The frontend replays recorded runs with **zero backend calls** on the public site
(a deliberate property, `docs/STATIC_DEPLOY.md`); live streaming exists in the local workspace. The
request budget's `max_inflight` already bounds concurrent work per process.

**What to change if live fan-out is exposed at scale.**

- Fan-out must be **broadcast-based** (one subscription per topic, many listeners) with a bounded
  per-connection buffer and a slow-consumer drop policy — the pipeline already counts drops rather than
  silently losing events (`DELIVERY_SEMANTICS.md`).
- Put fan-out behind the same pooled gateway as the API so connection count is bounded by the pool,
  and test it explicitly (Track D would have measured this; it is unmeasured — see
  `PERFORMANCE_LIMITS.md`).

## What is *not* recommended from this evidence

- **No new database or framework** on the strength of these runs. The spec's approval gates stand; the
  measured limits are addressable with batching, partitioning, caching and scale-out of what exists.
- **No capacity claim** for 10k/50k/100k users. The measurement region ends at 15k HTTP users on one
  laptop; the sections above describe *what would have to change*, not *what has been shown to work*.

## Mapping: bottleneck → change → user scale

| Measured bottleneck | Change | First scale it unblocks |
|---|---|---|
| One Node process, ~12–14k req/s | CDN + immutable hashed-asset caching (#1) | 10k anonymous |
| 152 kB gzip cold per visit | immutable edge cache (#1) | 10k–50k cold loads |
| API 2 req/s / 8 inflight per process | pooled shared budget + API replicas (#2) | 10k→50k API reads |
| repeated read DB round-trips | read cache (#3) | 50k |
| ~38 events/s single consumer | batch commits, partition + consumer group (#4) | write path at 50k–100k |
| SQLite single writer, read contention | replicas + keyset pagination (#5) | 100k reads |
| per-connection fan-out cost | broadcast fan-out + bounded buffers (#6) | 100k streaming |

The ordering matters: caching (#3) and batching (#4) are the cheapest large wins and should precede
replica/infra work (#5), which this evidence does not yet justify.
