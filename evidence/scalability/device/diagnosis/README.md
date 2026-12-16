# Bottleneck cost model — targeted device confirmations (GNAR-76)

These five files are **not** a new benchmark series. The rates were already measured and are
cited, not re-measured: pipeline ~38–39 events/s sustained and API ~2 ok req/s under
`RequestBudget` (`docs/SCALABILITY.md`, `docs/PERFORMANCE_LIMITS.md`,
`evidence/scalability/track-bc/`, `evidence/scalability/qa/`).

What is measured here is the **decomposition**: which part of one event, or one request, the
time actually goes to, with one variable changed at a time. Every number is produced by one
committed harness, `scripts/load/diagnose_cost.py`, run under the shared advisory lock.

The static cost model these numbers confirm or refute — with file and line references, the
ranked intervention list and the limits of the evidence — is `reports/GNAR-74.md`.

## Environment

| Item | Value |
|---|---|
| Host | `opstree-Latitude-3410` (Dell Latitude 3410), AC power |
| CPU / RAM | Intel i5-10310U, 4C/8T; 15,752 MB |
| Disk | Kingston SNVS500G NVMe, ext4 (`/dev/nvme0n1p2`, 187 G free) |
| OS / kernel | Ubuntu 24.04.5 LTS, kernel 6.8.0-155-generic, x86_64 |
| Python | 3.12.3 (`~/.capy/work/venvs/livelens`) |
| SQLite | 3.45.1 (stdlib build, `journal_mode=delete` unless a variant says WAL) |
| confluent-kafka | 2.16.2 (librdkafka 2.16.0) |
| jsonschema | 4.26.0 |
| Broker under test | `apache/kafka:4.4.0` in its own compose project `gnar76ls`, container `gnar76ls-kafka`, host port `19293` — no other stack touched |
| Commit | `976603b` (`976603b20b296d80af9fbe1b8baffba0ea8b8e56`), branch `main` |
| Ambient load | loadavg 2.4–3.1 on 8 threads; other crew stacks running and deliberately not stopped |

All synthetic events come from `scripts/load/synth_events.py` and every file is labelled
`synthetic: true`. Median synthetic record: **1,275 B** envelope, **300 B** payload
(`consumer_cost.json`). No request in any of these runs left the machine.

## Commands

The broker was started once, isolated, and left running for the `kafka` and `api` subcommands:

`docker compose` with project name `gnar76ls` over `docker-compose.yml` plus the local overlay,
bringing up the `kafka` service only: Kafka published on `127.0.0.1:19293`, the schema-registry port
on `18083`. The overlay takes its project-scoped container, volume and port variables from the
environment (`scripts/local_run.py` derives them); they are described here rather than written out
because the secret scanner reads any literal `NAME=value` line as a possible credential. No other
compose project was started, stopped or published over.

Every measurement, one locked window:

```
flock ~/.capy/work/scalability.lock -c \
  ".venv/bin/python scripts/load/diagnose_cost.py all \
   --out evidence/scalability/device/diagnosis --bootstrap 127.0.0.1:19293"
```

This run used the pre-existing interpreter `~/.capy/work/venvs/livelens/bin/python` instead of a
local `.venv`; its pins match `requirements.txt` exactly (Python 3.12.3, confluent-kafka 2.16.2,
jsonschema 4.26.0, fastapi 0.165.2). The harness itself imports nothing beyond the stdlib,
`requirements.txt` and `scripts/load/synth_events.py`.

Wall time 128 s. Each subcommand can be re-run alone (`sqlite-commits`, `consumer`, `kafka`,
`api`, `contention`); `kafka` and `api` create their own topics and their own projections and
leave no state behind.

## Files

| File | What it shows |
|---|---|
| `sqlite_commits.json` | Raw SQLite commit latency per durability setting (no product code): rollback+FULL median **7.10 ms**, WAL+FULL **3.05 ms**, WAL+NORMAL **0.024 ms**. Plus per-event cost when K events share one transaction: **8.40 ms** at 1/commit, 1.64 at 5, 0.51 at 20, 0.095 at 100 |
| `consumer_cost.json` | The product's own `Silver.apply` + consumer counters, one variable at a time: validation alone **0.34 ms/event**; the real shape **24.38 ms/event (41.0/s)**; apply-only 17.31; WAL+FULL 8.96 (111.6/s); WAL+NORMAL 1.05 (954.6/s); `synchronous=OFF` 0.96. Also the `SELECT count(*)` capacity guard at 1k/5k/20k rows (0.012–0.045 ms) |
| `kafka_split.json` | Real `consume_one` against a real broker: Kafka side alone **1.25 ms/event**; product path **26.15 ms/event (38.2/s)** — reproducing the historical 38.5/s; batching the Kafka commit changes nothing (25.15); relaxing the SQLite flush to WAL+NORMAL gives **2.34 ms/event (428/s)** |
| `api_probe_cost.json` | `/health/snapshot` in-process: the three `AdminClient` metadata probes are **~55 ms each**, snapshot total **170.1 ms** with the broker up, **6004.7 ms** with the broker dead (3 × 2 s timeout), **0.81 ms** with no broker configured. The two SQLite probes are 0.5 ms |
| `read_contention.json` | A reader process polling `probe_silver` while another process writes events: rollback journal **p95 1002 ms, 7 failures in 101 reads** (the 1 s `timeout` then `database is locked`); WAL **p95 0.87 ms, 0 failures, 1745 reads** |

## Limits of this evidence

- One laptop, one NVMe, ambient load from other stacks. Absolute ms will differ elsewhere;
  the **ratios** (7.10 → 3.05 → 0.024 ms per commit; 24.4 → 1.05 ms per event) are the finding.
- Two runs of the same shape differed by up to 30% (`apply only` measured 10.9 ms and 17.3 ms
  in two windows), so every figure here is one sample, not a distribution over runs.
- No product code was changed, so nothing here measures a fixed system end-to-end: the
  `WAL`/`batch`/`batched-commit` variants are experiments, not shipped behaviour.
- The `kafka` subcommand uses a single-partition topic, so it says nothing about parallel
  consumers or rebalancing.
