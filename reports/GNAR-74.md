# GNAR-74 — where the pipeline and API cost actually goes

Static cost model of the two paths that saturate first, plus the smallest measurements that
could confirm or refute it. No product code was changed, nothing was deployed, and no benchmark
matrix was re-run: the sustained rates are cited from `docs/SCALABILITY.md` /
`docs/PERFORMANCE_LIMITS.md` (`evidence/scalability/track-bc/`, `evidence/scalability/qa/`).

New numbers all live in `evidence/scalability/device/diagnosis/` with their commands, hardware
and versions (`README.md` there). Harness: `scripts/load/diagnose_cost.py`.

Measured on `opstree-Latitude-3410` (i5-10310U 4C/8T, 15.7 GB, Kingston SNVS500G NVMe, kernel
6.8.0-155), Python 3.12.3, SQLite 3.45.1, confluent-kafka 2.16.2, `apache/kafka:4.4.0` in its
own compose project `gnar76ls` on port 19293, commit `976603b`. Every run under
`flock ~/.capy/work/scalability.lock`; every event synthetic (`synthetic: true`).

## Headline

The pipeline ceiling is not the broker, not JSON-Schema, and not the Kafka offset commit. It is
**count of durable commits**: the consumer performs **three SQLite `synchronous=FULL` commits per
event** (event, heartbeat, progress) plus one Kafka offset commit, and one such commit costs
**7.10 ms** on this disk. Measured end to end on a real broker: **26.15 ms/event = 38.2 events/s**,
reproducing the historical 38.5/s. Removing the SQLite flush takes the same path to
**2.34 ms/event = 428/s**.

The API's 2 req/s ceiling is exactly `RequestBudget`'s refill rate — a **design limit**, confirmed
by the earlier load runs. But its *latency* tail is made of two things this analysis isolated:
**three `AdminClient` metadata probes at ~55 ms each, serialised per request** (170 ms median; 6.0 s
when the broker is dead), and **read stalls behind the projection's rollback-journal commits**
(p95 1002 ms, 7 hard failures in 101 reads, eliminated by WAL).

## Part 1a — the Bronze→Silver consumer path

### The per-event budget

| Component | Measured | Share of 26.15 ms | How |
|---|---:|---:|---|
| SQLite durable commits (3 per event) | ~24 ms | ~92% | `consumer_cost.json` V1 24.38 ms/event; `sqlite_commits.json` 7.10 ms per commit |
| Kafka synchronous offset commit | ~1.25 ms | ~5% | `kafka_split.json`, no-store variant 1.25 ms/event; batching it in the real path moved 26.15 → 25.15 ms |
| JSON-Schema admission + digests, decode, parse | 0.34 ms | ~1.3% | `consumer_cost.json` V0 (compiled validator, no I/O) |
| `SELECT count(*)` capacity guard | 0.012–0.045 ms | <0.2% | `consumer_cost.json`, 1k/5k/20k rows |

The durable-flush figure is not an inference from wall clock: `strace -f -c` on the same shape
counts **12.8 `fdatasync` calls per event** (`flushes_per_event.json`) — SQLite's rollback journal
needs several syncs per commit, and there are three commits.

### Code facts

One event through `python -m livelens consumer` (`src/livelens/__main__.py:118-123`) is:

1. `pipeline.consume_one` (`src/livelens/pipeline.py:195-233`):
   - `:196-198` `consumer_heartbeat()` **before** `poll` — a committed transaction per poll loop,
     message or not;
   - `:199` `client.poll(1.0)`, `:214` `json.loads(value)`;
   - `:215` `store.apply(record)` — its own transaction;
   - `:227` `client.commit(message=message, asynchronous=False)` — a synchronous group-coordinator
     round trip **per message** (and note the consumer is configured with
     `enable.auto.commit=False, enable.auto.offset.store=False`, `:187-192`);
   - `:230-232` `consumer_progress()` — **another** committed transaction, per message.
2. `Silver.apply` (`src/livelens/silver.py:114-187`):
   - `:116` `contract.validate_record(record)` — full schema pass + semantics;
   - `:130` `contract.decode_payload`, `:138` `json.loads(raw)`, `:139` `fields.extract`,
     `:145` `hashlib.sha256(contract.canonical_json(event))`;
   - `:154-187` one transaction containing: `SELECT … WHERE event_id=?` (`:155`),
     **`SELECT count(*) FROM events` (`:162`)**, `INSERT INTO events` (`:164`),
     `INSERT OR REPLACE INTO event_display` (`:170`), the minute-window upsert on `minute_counts`
     (`:176`) or `source_counts` (`:179`), and the USGS latest upsert (`:182`).
3. The projection is opened with `PRAGMA synchronous=FULL` (`silver.py:17`) and **never sets
   `journal_mode`**, so it runs SQLite's default `delete` (rollback) journal. A repository-wide
   grep finds `PRAGMA journal_mode=WAL` only in `sources.py:166` and `scripts/spark_stream.py:73` —
   never on the Silver projection.

Per-event repetition that is *not* O(1) work and buys nothing:

| Work | Times per event | Why it is there | Cost |
|---|---:|---|---|
| Full schema validation | 2 (producer `pipeline.py:99`, consumer `silver.py:116`) | admission at both ends | 0.34 ms each, ~1.3% total |
| `payload.data` decode | 3 (`contract.py:246`, `contract.py:120` inside `derived_ids`, `silver.py:130`) | base64/utf-8 → bytes for hashing and for parsing | included in 0.34 ms |
| `json.loads` of the payload | 2 (`contract.py:130`, `silver.py:138`) | identity re-derivation, then projection | small |
| `SELECT count(*) FROM events` | 1 (`silver.py:162`) | capacity guard at 100k | 0.045 ms at 20k rows |
| Durability flush | **3** (`silver.py:154`, `:82`, `:100`) | event, heartbeat, progress each own a transaction | ~24 ms |

Also note two structural facts the numbers do not punish yet:

- The index `events_source_ingest` (`silver.py:72-73`) is an **expression index on
  `julianday(ingest_time)`**, maintained on every insert while every read predicate that filters by
  time compares the *string* column. Anything that ranges over `ingest_time` cannot use it.
- "Windowing" is per-event: each event upserts one `minute_counts` row (`silver.py:176`). There is
  no batch, so the flush cost is paid per event, not per window.

The Bronze topic is provisioned with **3 partitions** (`ingest_control.py:32`), but the consumer is
a single process in the group: two of the three partitions are never consumed in parallel.

What is O(1) per event and fine: source/label checks, the primary-key `SELECT`, the four upserts,
the digest computations.

## Part 1b — the API request path

### Where the 2 req/s comes from

`RequestBudget` (`src/livelens/api_limits.py:9-50`), installed as middleware by default
(`api.py:26-27`): capacity **120**, refill **2.0/s**, `max_inflight` **8**, all guarded by one
`threading.Lock`. `acquire()` (`:23-37`) refills by elapsed monotonic time, rejects with **503**
when 8 requests are already in flight, then **429** when the bucket is empty. Throughput therefore
pins at the refill rate — the earlier load runs measured `1.13` and `2.0` ok req/s at 2 and 20
offered req/s (`evidence/scalability/qa/api_{2,20}rps.json`). The 120-token burst is consumed in
60 s of sustained load, so in practice every client shares 2 req/s per **process**. Nothing about
the host is involved: the budget is checked before any route runs.

### Per-request work

`GET /health/snapshot` (`api.py:228-233` → `health.build_snapshot`, `health.py:446-474`) runs, in
sequence, for every request:

| Probe | What it does | Measured |
|---|---|---:|
| `probe_broker` (`health.py:84-100`) | constructs a **new `AdminClient`**, `list_topics(timeout=2)`, `socket.timeout.ms=1000` | 55.3 ms |
| `probe_topic(bronze)` (`health.py:103-136`) | another **new `AdminClient`** for the same metadata | 54.9 ms |
| `probe_topic(dlq)` | a third **new `AdminClient`** | 54.5 ms |
| `probe_silver` (`health.py:139-163`) | new read-only SQLite connection, 3 queries | 0.63 ms |
| `probe_gold` (`health.py:166-185`) | new read-only SQLite connection, 2 queries | 0.41 ms |
| `probe_registry`, `probe_api`, `probe_dashboard` | unconfigured / in-memory / static | ~0 ms |
| **`build_snapshot` total** | | **170.1 ms** |

With the broker **dead**, the same page costs **6004.7 ms** — three 2 s metadata timeouts in series,
held while occupying one of the eight inflight slots. With no broker configured at all it is
**0.81 ms** (`api_probe_cost.json`). The page also writes on a GET when the CSV state DB is
configured (`api.py:230-232` calls `csv_ingest.reap_stalled_publish`, which updates `csv_batches`).

Other routes' per-request shape, from code:

- `/explore/{tier}` (`explore.py:307-345`) issues **two** queries — the page and a matching
  `SELECT count(*)` — ordered by `julianday(ingest_time) DESC`, and for the silver tier joins a
  **correlated subquery per row** to fetch `display_json` (`explore.py:334-338`).
- `/explore/tiers` (`explore.py:381-400`) runs three `GROUP BY` scans over `events`.
- `/v3/data-quality` (`api_v3.py:78-99`) runs two `count(*)` plus a `GROUP BY reason` over
  `quarantine`.
- `/sources` (`api.py:523-531`) calls `ingest_control.reap()`, then opens the source registry, which
  is itself a `synchronous=FULL` SQLite file (`overrides.py:81` shows the same pattern).
- `/health` (`api.py:136-167`) repeats a `count(*)`, `max(ingest_time)` and **its own**
  `broker_status()` → one more `AdminClient` (`api.py:93-103`), i.e. ~55 ms again.

### What is accidentally serialised

1. **Projection readers vs the consumer's commits.** The projection uses the rollback journal, so a
   writer takes an EXCLUSIVE lock while it writes pages back; readers are blocked and, after their
   `timeout=1.0` (`health.py:78-79`), fail with `database is locked`. Measured across processes
   (no shared GIL): rollback journal → **p95 1002 ms, max 2004 ms, 7 failed reads out of 101** in a
   10 s window while the consumer wrote; WAL → **p95 0.87 ms, max 19 ms, 0 failures, 1745 reads**
   (`read_contention.json`). This is the most likely source of the bimodal API latency in the
   earlier runs (`p50` in the tens of ms, `p95` in the hundreds).
2. **Broker metadata probes are per request and per call site**, never shared or cached: three
   client constructions in one snapshot, a fourth in `/health`.
3. Not a bottleneck, for the record: the budget's single lock (2/s keeps it uncontended), the
   threadpool (sync endpoints, budget caps at 8 in flight), and SQLite connection setup
   (`database()` opens a fresh read-only connection per request, ~0.1 ms).

## Part 2 — targeted confirmations

| Hypothesis | Result | Evidence |
|---|---|---|
| Kafka offset commit is the consumer's wall | **refuted** — 1.25 ms/event alone; batching it in the real path changed nothing (26.15 → 25.15 ms) | `kafka_split.json` |
| SQLite durable commits are the consumer's wall | **confirmed** — 7.10 ms per commit × 3 per event ≈ 24 ms of 26.15 | `sqlite_commits.json`, `consumer_cost.json`, `flushes_per_event.json` |
| Per-row JSON-Schema re-validation dominates (as `PERFORMANCE_LIMITS.md` states) | **refuted** — 0.34 ms/event with the compiled validator (1.3%) | `consumer_cost.json` V0 |
| The `count(*)` capacity guard is O(N) and will bite | **partly** — it does scan, but costs 0.045 ms at 20k rows (<0.2%); not a throughput factor | `consumer_cost.json` |
| Batching commits pays | **confirmed** at SQL level — 8.40 ms/event at 1/commit → 1.64 at 5 → 0.51 at 20 → 0.095 at 100 | `sqlite_commits.json` |
| `/health/snapshot` latency is the broker probe | **confirmed** — 3 × ~55 ms of a 170 ms page; 6.0 s when the broker is dead | `api_probe_cost.json` |
| Readers block behind the consumer | **confirmed** — rollback p95 1002 ms and 7 failures; WAL 0.87 ms and none | `read_contention.json` |

## Part 3 — ranked interventions

Effect is what was measured here or is arithmetic on a measurement; complexity is S/M/L for a
careful, tested change. **Kind** says whether the item is a measurement-only experiment or a product
change that needs the founder's approval before anyone writes it.

| # | Change | Measured anchor | Estimated effect | Complexity | Kind |
|---:|---|---|---|---|---|
| 1 | `PRAGMA journal_mode=WAL` on the Silver projection (keep `synchronous=FULL`) | 7.10 → 3.05 ms/commit; consumer 24.4 → 8.96 ms/event | **~2.7×** pipeline (38 → ~110/s), strictly durable; also removes reader stalls | S | product |
| 2 | Stop committing health counters per event — coalesce heartbeat/progress the way `ingest_worker.Stats` already coalesces its counters (`ingest_worker.py:27-49`) | V1 24.4 vs V2 17.3 ms/event | **~1.4×** alone; combined with #1 it is 3 commits → 1 | S | product |
| 3 | Batch the event transaction: one commit per K events | 8.40 → 1.64 (K=5) → 0.51 (K=20) → 0.095 (K=100) ms/event | **10–80×** on the flush component; realistic ceiling ~600–1000/s per process (Kafka side caps at ~1660/s) | M | product |
| 4 | `synchronous=NORMAL` instead of `FULL` (WAL) | 3.05 → 0.024 ms/commit; real path 26.15 → 2.34 ms/event | **up to 11×**; trades OS-crash durability of recent commits for speed — a founder decision, not an engineering one | S | product |
| 5 | Cache/share broker metadata: one `AdminClient` per snapshot with a short TTL, not three per request | 3 × ~55 ms = 170 ms; dead broker 6005 ms | **−65%** latency per snapshot; outage tail 6.0 s → 2.0 s (or ~0.1 s with a 100 ms socket timeout) | S | product |
| 6 | Run 2–3 consumers over the 3 provisioned partitions | `PROVISION_TOPIC_PARTITIONS = 3` (`ingest_control.py:32`), one consumer process today | ~N× on parse/validate/network; bounded by the single SQLite writer unless the projection is sharded | M | product |
| 7 | Keep the event count in memory instead of `SELECT count(*)` per event | 0.045 ms at 20k rows | <1%; only worth doing while touching `apply` for #1–#3 | S | product |
| 8 | Validate/decode/parse once per event instead of twice | 0.34 ms validation; 3 decodes + 2 parses | ~0.3 ms/event of CPU — matters above ~300/s, invisible at 38/s | S | product |
| 9 | Raise `refill_per_second`/`max_inflight`, or run API workers behind a shared budget | 2.0 ok req/s = refill rate; 429/503 beyond | linear with the refill rate and with worker count | M | product (design limit, founder) |
| 10 | Per-route query work: a stored epoch column for `ingest_time`, drop the duplicate `count(*)`, remove the per-row display subquery | `explore.py:307-345`, `:334-338` | unmeasured — needs a seeded stack to time; would not move anything until the budget is lifted | M | measurement-only first |

Sequencing that follows from the numbers: #2 and #1 are one small, testable change to `silver.py`
plus its durability documentation; #3 then decides whether the remaining per-event flush matters;
#4 is a policy question for the founder; #5 is a separate, equally small change on the API side.

Two things to be explicit about, because they would be easy to sell and are not yet true:

- Nothing above has been implemented, so "38 → 110/s" is an estimate from measured component
  costs, not a measured system.
- #3 and #4 multiply with each other and with partition parallelism; the numbers are per component,
  so they must not be added.

## Corrections to existing documents

`docs/PERFORMANCE_LIMITS.md:18` attributes the pipeline wall to "per-message synchronous Kafka
offset commit + SQLite `synchronous=FULL` + per-row schema re-validation". Two of those three are
wrong or immaterial: the synchronous Kafka commit is ~5% (and batching it changes nothing), and
schema re-validation is ~1.3%. The SQLite flush is ~92%, and it is **three** flushes per event, not
one. `docs/SCALABILITY.md:153-155` repeats the "pair of durable flushes" framing. Both are corrected
in this commit, pointing at the evidence above.

## What I did not measure and why

- **Any fixed system.** No product code changed, so no end-to-end "after" number exists. The
  variants in the harness are experiments, and are labelled as such.
- **Per-route API latency under load** (`/explore/*`, `/metrics/*`, `/v3/*`). Decomposing those needs
  a seeded stack and the full load matrix, which the brief excluded and the earlier `qa/api_*` mix
  runs already cover at the aggregate level.
- **Parallel consumers / distinct partitions.** One consumer process and a single-partition test
  topic are all this run created; rebalancing behaviour needs a multi-partition topic and more
  processes.
- **Memory-pressure / OOM behaviour.** Unchanged from `PERFORMANCE_LIMITS.md`: it risks OOM-killing
  a broker shared with other crew stacks.
- **The HTTP, browser, and frontend tracks.** Already measured (`evidence/scalability/track-a/`);
  re-running them would say nothing about the two paths asked about here.
- **A durability-failure experiment** (`synchronous=NORMAL` then pulling the power) — it would
  damage this shared device, so #4's tradeoff is described from the SQLite contract, not measured.
- **Distribution over repeated runs.** Two runs of the same shape differed by up to 30%
  (`apply only`: 10.9 ms and 17.3 ms), so each figure here is one sample on a host with ambient
  load from other stacks (loadavg 2.4–3.1 on 8 threads).
