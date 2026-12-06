# LiveLens

An adaptive real-time data engineering and observability platform for public event feeds, built to
be judged on evidence rather than adjectives: every claim below names the command that produced it
and the file holding its raw output.

**Status: V1 release candidate, gate not reached — 11 met, 2 partial, 1 not met** at
`f41747f` (built on CI run [47615996935](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47615996935),
both jobs, including a secret scan and a replay against a real broker). What still blocks a release: the
anomaly false-alarm target is measured and missed, the dashboard has no override control, and a release
start is two commands on a physical 4 GB machine. The
[acceptance table](docs/ACCEPTANCE_CRITERIA.md#v1-gate) has the per-criterion status and the ordered
blocker list.

LiveLens is small on purpose: one Kafka broker, one SQLite projection, one read-only API. Nothing on
the default path costs money, needs an API key, calls an LLM, or sends telemetry.

---

## What it is

LiveLens ingests three source types — two public feeds and a local file — admits every record through a frozen contract, keeps
the raw envelope in Kafka, and projects an idempotent Silver table plus minute counts that a
dashboard and a machine can query.

- **Sources.** Wikimedia RecentChanges over SSE (`src/livelens/pipeline.py`, `wikimedia.py`), the
  USGS `all_hour` GeoJSON summary by gated one-shot poll (`bounded_sources.py`), and CSV
  (`bounded_sources.csv_records()`, `csv_ingest.publish_csv`). CSV is validated whole under bounds,
  written to a digest-named `0600` spool with `O_EXCL`, and only published when re-read through that
  spool — and only with `--confirm-publish` against a broker the operator configures. There is no
  egress-isolation guarantee, so the trust boundary is file content, not network reach.
- **Admission.** `livelens.contract.validate_record` runs the frozen JSON Schema plus the semantics
  a schema cannot express (decoded size, hash, RFC 3339 bound, identity recomputation) on every
  record at the producing boundary. `produce()` refuses anything unadmitted.
- **Broker.** Apache Kafka 4.4.0 in KRaft mode plus Apicurio Registry 3.3.6, both Apache-2.0,
  digest-pinned and resource-limited in `docker-compose.yml`.
- **Projection.** One consumer commits its offset only after the SQLite transaction persists either
  the accepted observation and its minute count, or bounded quarantine metadata.
- **API.** FastAPI, read-only, never returns raw events, editor names or cursor values. `/health/snapshot`
  (`livelens.health/1`) is a typed component status where every value comes from a probe taken for that
  snapshot — no timers, uptime or process-name inference.
- **Dashboard.** React/Vite, four screens (Overview, Pipeline Health, Source Inspector, Alerts),
  light/dark/system appearances from one semantic token set, a development-fixture mode and a
  hash-verified historical replay mode.
- **Classification.** A workload classifier (`STREAMING`/`MICRO_BATCH`/`BATCH`/`UNKNOWN`) that sees
  arrival timestamps only. It never opens, closes or reconfigures a source connection; the API exposes
  it as an instantaneous sample, not a source-health signal.

What it is not: not production telemetry, not a hosted service, not an accuracy claim on real feeds,
and not a system with an end-to-end delivery guarantee. See [Not verified](#not-verified).

---

## Start locally

Requirements: Python 3.12 with venv support, Docker with Compose, Node 22+ for the dashboard, and
network access to install Python/npm packages and to reach the public feeds.

### Fast path — one command, no broker (verified)

```sh
bash scripts/run_synthetic_demo.sh
```

Creates `~/.capy/work/venvs/livelens-synthetic-preview` on first run, installs
`requirements.txt`, and serves a fixed synthetic fixture on `127.0.0.1:8000` (override with
`LIVELENS_DEMO_PORT`). Every response is labelled `SYNTHETIC PREVIEW — NOT LIVE`,
`/provenance` reports `demo_replay: not_established`, and there is no broker, source connection or
dashboard. Stop with Ctrl-C. This is a preview, not a V1 launch.
Evidence: [`evidence/synthetic_preview_2026-12-06.log`](evidence/synthetic_preview_2026-12-06.log).

### Full stack — one command

```sh
python3 -m venv ~/.capy/work/venvs/livelens-b
~/.capy/work/venvs/livelens-b/bin/pip install -r requirements.txt

LIVELENS_PROJECT=mylens \
LIVELENS_API_PORT=8000 \
LIVELENS_KAFKA_PORT=9192 \
LIVELENS_SOURCE=none \
~/.capy/work/venvs/livelens-b/bin/python scripts/local_up.py
```

One supervisor starts the broker, the consumer and the API as an isolated compose project, checks
the ports are free first, and stops them together on Ctrl-C. Run it with the venv that has
`requirements.txt` installed or it refuses and names the missing modules. `--status` prints each
component's state plus live API/Kafka probes, `--down` stops the run and preserves the Kafka volume,
`--remove-volumes` deletes it, and `--help` lists the rest. Add a source with
`LIVELENS_SOURCE=wikimedia` (plus `LIVELENS_USER_AGENT`) or `LIVELENS_SOURCE=usgs`.

Then the dashboard, in a second terminal:

```sh
cd frontend && npm ci
LIVELENS_FRONTEND_PORT=5173 LIVELENS_API_PORT=8000 LIVELENS_REPLAY_PORT=8001 npm run dev
```

The Vite dev server proxies `/api` to the API and `/demo.json`, `/manifest.json`,
`/pipeline_run.json` to the replay server; start that server separately against the verified artifact
(`PYTHONPATH=src python3 scripts/serve_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06 --port 8001`).
Full flag and environment reference: [`docs/LOCAL_RUN_CONTRACT.md`](docs/LOCAL_RUN_CONTRACT.md).

Verified end to end: at `51ef1cd` the supervisor reported `state: running` with API and broker
healthy, `/health` answered `overall_status: degraded` (correct — no source was started), and the e2e
script asserted the screens plus the sticky replay banner at 1440x900 and 320x800 with zero axe
violations ([transcript](evidence/local_run_rel1_2026-12-06.log),
[desktop](evidence/local_run_rel1_desktop_2026-12-06.png),
[mobile](evidence/local_run_rel1_mobile_2026-12-06.png)). At `2a671db` the four screens and both
appearances are captured at 1440x900 and 375x812 with per-state matrices
([`frontend_hig_states_2026-12-06.log`](evidence/frontend_hig_states_2026-12-06.log),
[`hig-dark-1440x900-pipeline.png`](evidence/hig-dark-1440x900-pipeline.png)). No source connection ran
in either, so this proves the stack starts, the API answers and the UI renders — not feed completeness
or delivery.

### Or start the pieces by hand

Useful when you want the consumer, source and API in separate terminals
([`docs/PHASE_B_RUN.md`](docs/PHASE_B_RUN.md) has the long form):

```sh
B=~/.capy/work/venvs/livelens-b/bin/python      # or any venv with requirements.txt
mkdir -p ~/.capy/work/livelens-data && docker compose up -d kafka

# terminal 1 - consumer
PYTHONPATH=src $B -m livelens consumer --db ~/.capy/work/livelens-data/silver.sqlite3

# terminal 2 - Wikimedia source (add --limit 3 for a finite smoke)
PYTHONPATH=src LIVELENS_USER_AGENT='LiveLensBot/0.1 (https://github.com/GeeteshSingh)' \
  $B -m livelens source --source-db ~/.capy/work/livelens-data/source.sqlite3

# terminal 3 - API
PYTHONPATH=src LIVELENS_DB=~/.capy/work/livelens-data/silver.sqlite3 \
  LIVELENS_SOURCE_DB=~/.capy/work/livelens-data/source.sqlite3 \
  LIVELENS_USGS_POLL_DB=~/.capy/work/livelens-data/usgs-poll.sqlite3 \
  LIVELENS_CSV_STATE_DB=~/.capy/work/livelens-data/csv-state.sqlite3 \
  $B -m uvicorn livelens.api:app --host 127.0.0.1
```

Optional, all with `PYTHONPATH=src`: one real USGS poll (`python -m livelens usgs --poll-db ...`) and
local CSV validation (`python -m livelens csv-check --file public.csv`) or an operator-confirmed
publish (`python -m livelens csv-ingest --file public.csv --confirm-publish`).

### Tests

```sh
PYTHONPATH=src python3 -m unittest discover -s tests      # 229 tests at 15e878f
cd frontend && npm ci && npm test && npm run build       # 15 tests, then tsc + vite build
```

The Python suite needs `pip install -r requirements.txt`; tests import from `src/`.

`pytest` is not used. [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs both suites, the
design checks and both dependency audits on every push and pull request to `main`, in one cached
`ubuntu-latest` job with no secrets, no paid services and actions pinned to commit SHAs. A second job
runs `scripts/verify_pipeline_replay.py` against a single-node Kafka service container from the same
digest-pinned image the local stack uses. It is honest about its hole — the 5 broker-guarded tests in
`tests/test_pipeline.py` want a broker on their own port and are skipped, and the job summary says so
on every run — and it fails on any `pip-audit` advisory that `.github/audit/pip-audit-triage.txt`
does not name with a written reason, or on a triage entry that no longer applies. A gitleaks scan of
the full commit history and the working tree runs before anything installs; every allowlist entry in
`.gitleaks.toml` must carry a reason or the scan refuses to run. The suite itself is
host-independent: it passes with `HOME` pointing at an empty directory (`evidence/ci_hermeticity_2026-12-06.log`).

At `15e878f` the Python suite is 229 tests (5 skipped without a broker) and the frontend is 15
([`evidence/release_docs_check_2026-12-06_d.log`](evidence/release_docs_check_2026-12-06_d.log)).
The workflow is green on `main`: Actions run
[47612879291](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47612879291), both jobs, head
`2a671db`, with the per-step transcript in
[`evidence/ci_github_run_2026-12-06.log`](evidence/ci_github_run_2026-12-06.log).

---

## Architecture

```mermaid
flowchart TB
  subgraph feeds["Public feeds — untrusted input"]
    W["Wikimedia RecentChanges<br/>SSE"]
    U["USGS all_hour GeoJSON<br/>one-shot poll, 60 s gate"]
    C["CSV file<br/>validated spool, operator-confirmed"]
  end

  subgraph adapters["Adapters — one durable reader per source"]
    WAD["pipeline.source() + wikimedia.envelope()<br/>cursor checkpointed after broker ack"]
    UAD["bounded_sources.poll_usgs() / publish_usgs()<br/>durable poll state, 8 endpoints max"]
    CAD["csv_records() → publish_csv()<br/>1 MiB / 1,000 rows / 64 cols / 4,096 chars<br/>digest-named 0600 spool"]
  end

  ADM["Admission gate<br/>contract.validate_record()<br/>frozen JSON Schema + semantics"]

  K[("Kafka 4.4.0 KRaft<br/>livelens.bronze.raw.v1<br/>24 h retention eligibility")]

  subgraph projection["Projection — single consumer"]
    CON["pipeline.consume_one()<br/>offset committed after the SQLite transaction"]
    SIL["Silver.apply()<br/>SQLite: events, minute_counts,<br/>source_counts, usgs_latest, quarantine"]
  end

  API["FastAPI, read-only<br/>/health /health/snapshot /metrics/windows /metrics/anomalies<br/>/classification /provenance /sources/* /limits"]

  FE["React + Vite dashboard<br/>Overview · Pipeline Health · Source Inspector · Alerts<br/>light / dark / system, projection, fixture and replay modes"]

  subgraph replay["Replay"]
    EXP["scripts/export_demo_replay.py"]
    ART["verified static artifacts<br/>evidence/demo_replay_usgs_verified_2026-12-06/"]
    SRV["scripts/serve_demo_replay.py<br/>3 allowlisted routes, hashes verified"]
  end

  CLS["Workload classifier<br/>detect/workload.py + tracker + audit<br/>arrival timestamps only"]

  W --> WAD
  U --> UAD
  C --> CAD
  WAD --> ADM
  UAD --> ADM
  CAD --> ADM
  ADM --> K
  K --> CON --> SIL
  SIL --> API --> FE
  SIL --> EXP --> ART
  ART --> SRV
  SRV -.->|fixed bytes| FE
  SIL -.->|deduplicated ingest times| CLS
  CLS -.->|labels never reconfigure a source| adapters
```

Two properties this shape is meant to have, and what is actually proven:

- **Control plane and data plane are separate.** The classifier is fed from stored ingest timestamps
  and can never touch a connection. That the separation *prevents* loss or reconnect storms under
  label flips is asserted by design and unit-tested per component, but the end-to-end label-flip
  invariant (AC-V1-07) has **not** been run.
- **Bronze is append-only before classification.** Every adapter writes an admitted envelope to the
  topic before anything downstream sees it. Pre-Bronze quarantine and a dead-letter topic do not
  exist yet: a malformed or oversized frame stops the source at its last acknowledged cursor.

## Data flow

```mermaid
sequenceDiagram
  autonumber
  participant S as Feed
  participant A as Adapter
  participant C as contract.validate_record
  participant K as Kafka (Bronze)
  participant P as Consumer
  participant D as SQLite (Silver/Gold)
  participant X as API
  participant B as Browser

  S->>A: bytes (SSE frame / GeoJSON snapshot / CSV row)
  A->>C: envelope + raw payload
  C-->>A: admitted, or a closed quarantine reason code
  A->>K: produce (acks=all, idempotent)
  K-->>A: acknowledgement
  A->>A: persist cursor / poll / batch state (after ack)
  K->>P: fetch
  P->>D: BEGIN; apply observation + minute count, or quarantine metadata; COMMIT
  P->>K: commit offset (only after the transaction)
  X->>D: read-only query (events, counts, quarantine)
  X->>D: /health/snapshot probes (COUNTs, broker metadata)
  X-->>B: JSON: counts, anomaly scores, instantaneous label, provenance, component status
  B->>B: render; mark a failed refresh stale
```

Replay and demo modes bypass the live path deliberately:

```mermaid
flowchart LR
  DB[("SQLite projection")] --> EX["export_demo_replay.py<br/>aggregate only, no raw events"] --> ART["demo.json + manifest.json<br/>+ pipeline_run.json"]
  ART --> V["verify_demo_replay.py<br/>SHA-256 chain"]
  ART --> SRV["serve_demo_replay.py<br/>loopback, 3 routes"]
  SRV --> UI["Dashboard · HISTORICAL DEMO_REPLAY"]
  ART -.->|hashes prove file integrity, not source authenticity| AUD["Auditor"]
```

The static replay artifact is one real USGS snapshot: 10 observed records, 10 unique, 10 windows,
two independent Kafka→Silver/Gold replays agreeing, zero raw payloads exported
([`evidence/demo_replay_verified_capture_2026-12-06.log`](evidence/demo_replay_verified_capture_2026-12-06.log)).
It is historical: `recorded_at` is the adapter machine's receipt time, not your clock.

---

## What was verified

Every row is a command that ran in this repository; the file holds its raw output. Environment:
`opstree-Latitude-3410`, 8 vCPU, 15.7 GiB RAM, Ubuntu 24.04, Python 3.12.3, Node 22, Docker 29.1.3.

| Claim | Command | Evidence |
|---|---|---|
| One command serves a labelled synthetic preview with no broker | `python3 scripts/verify_synthetic_demo.py` → `one_command=passed mode=SYNTHETIC_PREVIEW live=false` | [`synthetic_preview_2026-12-06.log`](evidence/synthetic_preview_2026-12-06.log) |
| Kafka + registry boot from empty volumes and round-trip real records | `scripts/roundtrip_demo.py` | [`compose_roundtrip_2026-12-06.md`](evidence/compose_roundtrip_2026-12-06.md), [`admission_roundtrip_2026-12-06.md`](evidence/admission_roundtrip_2026-12-06.md) |
| Admission refuses injected invalid records through the producing path | `unittest tests.test_contract` | [`admission_schema_coverage_2026-12-06.md`](evidence/admission_schema_coverage_2026-12-06.md) |
| Detector scores 1.000 strict accuracy on a held-out synthetic suite | `python3 scripts/evaluate_detector.py --split heldout` | [`detector_eval_heldout.md`](evidence/detector_eval_heldout.md) |
| Detector decisions are transport-invariant (SSE = poll = file tail) | `scripts/evaluate_adversarial.py --date 2026-12-06` | [`detector_adversarial_2026-12-06.md`](evidence/detector_adversarial_2026-12-06.md) |
| Detector degrades in identifiable regions | `python3 scripts/stress_detector.py` | [`stress_sweep.md`](evidence/stress_sweep.md) |
| Detector throughput is far above the feed rate | `python3 scripts/bench_detector.py` | [`bench_detector.md`](evidence/bench_detector.md) |
| Feeds serve the documented schema, licence and attribution | live probes | [`data_sources_2026-12-06.md`](evidence/data_sources_2026-12-06.md) |
| USGS → Kafka → Silver → Gold → API works on real snapshots | `scripts/verify_usgs_pipeline.py` | [`phase_c_usgs_live_2026-12-06.log`](evidence/phase_c_usgs_live_2026-12-06.log) |
| Broker retention is segment-granular and asynchronous | `bash scripts/retention_probe.sh` | [`retention_mechanism_2026-12-06.md`](evidence/retention_mechanism_2026-12-06.md) |
| API answers bounded queries and enforces a request budget | `scripts/verify_api_http.py`, `scripts/measure_classification_query.py` | [`api_rate_tests_2026-12-06.log`](evidence/api_rate_tests_2026-12-06.log), [`api_query_2026-12-06.log`](evidence/api_query_2026-12-06.log) |
| Replay artifacts verify byte-for-byte and reject tampering | `python3 scripts/verify_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06` | [`demo_replay_verified_capture_2026-12-06.log`](evidence/demo_replay_verified_capture_2026-12-06.log) |
| One command starts broker + consumer + API and the dashboard e2e passes | `scripts/local_up.py`, then `node scripts/e2e-check.mjs` | [`local_run_rel1_2026-12-06.log`](evidence/local_run_rel1_2026-12-06.log), [desktop](evidence/local_run_rel1_desktop_2026-12-06.png), [mobile](evidence/local_run_rel1_mobile_2026-12-06.png) |
| Dashboard builds, passes unit tests and axe with no violations | `npm test && npm run build`, `scripts/e2e-check.mjs` | [`frontend_final_contract_2026-12-06.log`](evidence/frontend_final_contract_2026-12-06.log), [`frontend_accessibility_2026-12-06.log`](evidence/frontend_accessibility_2026-12-06.log) |
| Four screens render probe-derived states in both appearances | `evidence/hig-*.png` screenshots at 1440x900 and 375x812, per-state matrices | [`frontend_hig_states_2026-12-06.log`](evidence/frontend_hig_states_2026-12-06.log), [`frontend_hig_matrix_2026-12-06.log`](evidence/frontend_hig_matrix_2026-12-06.log), [`HEALTH_CONTRACT.md`](docs/HEALTH_CONTRACT.md) |
| CI is green on `main`, with a real-broker replay job | `gh run view 47612879291` | [`ci_github_run_2026-12-06.log`](evidence/ci_github_run_2026-12-06.log) |
| A fresh clone reaches a live API in 57 s with one command | `bash scripts/verify_fresh_clone.sh` | [`fresh_clone_2026-12-06_b.log`](evidence/fresh_clone_2026-12-06_b.log) |
| The frozen detector agrees with the pre-committed labels on 9 real windows | `python3 scripts/evaluate_real_feeds.py --date 2026-12-06` | [`real_feed_classification_2026-12-06.md`](evidence/real_feed_classification_2026-12-06.md), [`REAL_FEED_VALIDATION.md`](docs/REAL_FEED_VALIDATION.md) |
| Three replay runs produce one digest | `scripts/verify_pipeline_replay.py --runs 3` | [`replay_determinism_2026-12-06.log`](evidence/replay_determinism_2026-12-06.log), [`pipeline_replay_determinism_2026-12-06.log`](evidence/pipeline_replay_determinism_2026-12-06.log) |
| Label flips cause no loss, duplicate or rebalance at 10,000 events | `scripts/verify_label_flip_invariants_10k.py` | [`label_flip_invariants_10k_2026-12-06.log`](evidence/label_flip_invariants_10k_2026-12-06.log) |
| The anomaly estimator misses its false-alarm target, measured and published | `scripts/evaluate_anomaly_heldout.py` | [`anomaly_evaluation_heldout_2026-12-06.md`](evidence/anomaly_evaluation_heldout_2026-12-06.md) |
| Pre-Bronze rejects land in a bounded DLQ with a reason code, not raw bytes | `scripts/verify_pre_bronze_quarantine.py` | [`pre_bronze_quarantine_2026-12-06.log`](evidence/pre_bronze_quarantine_2026-12-06.log) |
| The API emits a typed, probe-derived health snapshot | `scripts/verify_health_snapshot.py` | [`health_snapshot_2026-12-06.log`](evidence/health_snapshot_2026-12-06.log) |

`docs/EVIDENCE.md` is the full index; it also lists what each number does **not** mean.
The detector config hash `b8fb072880a5cc1c` is frozen; no threshold moved during any of these runs.

---

## Measured limits

All figures are from the files above on the named host. None of them is a capacity plan, an SLA or a
production benchmark.

| What | Measured | Scope and caveat |
|---|---|---|
| Wikimedia feed rate | 40.6 events/s (1,828 events in 45.1 s) | one sample, one stream, 2026-12-06 |
| Kafka + registry footprint | ≈0.61 GiB idle; 0.75 GiB at 500 events/s | single node, raft of one, 2 GiB container ceiling |
| Detector observe throughput | 328,602 events/s, 2.7 µs per evaluate; 64 MiB peak RSS | 1 vCPU sandbox, single thread, generated arrays |
| Held-out classification quality | strict accuracy 1.000, macro-F1 1.000, all recalls 1.000 | 100 synthetic traces, 104 samples, 419,730 events; suite is easy |
| Classification latency | STREAMING median 19.4 s / p90 424.5 s; MICRO_BATCH 168.7 / 1,535.9 s; BATCH 11,765.9 / 36,309.1 s | data-time seconds; BATCH p90 is ~10 h |
| Label flaps | mean 0.390, max 6 per trace | one fixture family still flaps 8 times before settling |
| API classification read | p50 9.503 ms, p95 22.095 ms, p99 23.135 ms | 100,000 synthetic rows, single client, 50 samples, after index creation |
| API request budget | 120 burst, 2 requests/s refill, 8 in flight | per process; all clients share it; not distributed |
| Projection capacity | 100,000 events and 100,000 quarantine rows | reaching either cap **stops** consumption; no expiry |
| Bronze retention | 24 h eligibility, 64 MiB segments, hourly roll, 60 s check | a floor, not a deadline; a stopped broker deletes nothing |
| USGS poll policy | ≥60 s between attempts | local policy from the 1-minute refresh, not a provider guarantee |
| CSV bounds | 1 MiB file, 1,000 rows, 64 columns, 4,096 chars/field | validation plus operator-confirmed spool publish; no egress isolation |
| Replay artifact | 10 observations, 10 unique, 10 windows, 2 matching replays | one snapshot; not live-stream completeness |
| Fresh clone to a live API | 57 s from `git clone` to `/health` 200 (venv 33 s, stack reachable at +52 s) | 8 vCPU / 15.4 GiB, one command, no source; not a 4 GB machine and not the dashboard |
| Dashboard bundle | 236.63 kB JS (72.98 kB gzip), 22.55 kB CSS | production build at `2a671db`, light+dark tokens, four screens |
| Replay determinism | 3 independent projections, one digest `d10db6c6…` | synthetic USGS input; pinned event time, not a live feed |

---

## Not verified

This section is the point of the README. Anything here is a **no**, not a "should work".

- **The V1 gate.** Not reached: 11 criteria met (two only within a synthetic scope, one only as
  conformance, one only within the label-flip harness, one only at API scope, one for a single recorded
  snapshot), 2 partial, 1 not met. The ordered blocker list is in
  [ACCEPTANCE_CRITERIA.md](docs/ACCEPTANCE_CRITERIA.md#what-blocks-a-v1-release).
- **Anomaly detection targets (AC-V1-10).** Measured against a frozen estimator and **missed**: 0.83 /
  1.05 / 0.97 false alarms per 1,000 held-out windows at means 25 / 250 / 2500 (upper 95% bounds 1.30 /
  1.57 / 1.46), +5σ recall 100%, precision 0.84–0.92, delay 0 windows, first 60 windows unscored. The
  legacy 20-window MAD was far worse on the same data. No tuning after the freeze; alerts are neither
  persisted nor delivered.
- **The label-flip invariant, and what it does not prove (AC-V1-07).** It holds at the criterion's
  scale — 10,000 events through the real SSE adapter and a real broker with 21 audited forced label
  changes, 0 duplicates, 1 adapter connection, 1 assignment — but the flips are forced overrides rather
  than organic arrival inference, and the events are synthetic. There is still **no end-to-end
  at-least-once, effectively-once or no-loss claim** anywhere in this repo; the only measured delivery
  behaviour is offset commit/re-delivery around the broker in `admission_roundtrip_2026-12-06.md`.
- **The override in the dashboard (AC-V1-11).** The override itself is real: the API enforces
  actor/reason, keeps the computed label live underneath, verifies an append-only hash chain and
  refuses a tampered store with 503, with the store enabled by default in the supervisor. What does
  not exist is a control for it in the Inspector, and the audit head is not anchored outside the
  writer.
- **Calibration (AC-V1-05).** Held-out has zero strict errors, so calibration is **not demonstrated**.
  Reported confidence is an uncalibrated heuristic score.
- **Real-feed accuracy.** The 9-window real-feed result is *conformance*: the labels come from the
  same written rule and the same cut-offs as the detector, over bounded windows on one day. It is not
  accuracy against independent ground truth and says nothing about other days, sources or loads.
- **A one-command start including the dashboard, on a physical 4 GB machine (AC-V1-01).** The stack
  is one command (57 s to `/health`), the dashboard is a second (`npm run dev`, 11 s later), and the
  bounded run caps everything at 4 GiB on an 8 vCPU / 15.4 GiB host. `scripts/local_up.py` supervises
  broker, consumer, API and an optional source — not the frontend.
- **Secret-scan coverage.** The gate runs gitleaks over the full history and the working tree in both
  CI jobs with one described exemption, and it catches planted credentials in a throwaway clone. It is
  a scanner, not a security review.
- **CSV egress isolation.** None. Publishing is opt-in and gated by a validated spool, but a
  host-gateway listener was reachable from an internal Docker network, so nothing stops a run from
  reaching a broker the operator did not intend. Publish only to a broker you control.
- **Accessibility beyond the audited screens.** axe reports no violations on the audited states at
  two viewport sizes in both appearances. A full WCAG 2.2 AA audit of every state, with a screen
  reader, has not been done.
- **Security review.** No independent security assessment, no fuzzing, no threat model beyond the
  trust-boundary rules in `docs/MASTER_SPEC.md` §9 and the CSV boundary above.
- **Full-source replay and crash proofs.** Replay determinism is proven on a synthetic input; no
  live-feed completeness, no `kill -9` equivalence and no exactly-once claim exists.

---

## Known limitations

- **Single node, single consumer.** Kafka runs with replication factor 1; the SQLite projection
  accepts one consumer. There is no failover.
- **State is capped and never expires.** At 100,000 events the consumer stops rather than evicting.
  Dedup state is permanent because expiry without a replay bound would re-admit old redeliveries.
- **Pre-Bronze quarantine is metadata-only.** A rejected frame lands in a bounded DLQ
  (`livelens.quarantine.raw.v1`) carrying the reason code, source and payload digest — never payload
  bytes — so it cannot be replayed from there. A malformed frame still stops the source at its last
  acknowledged cursor and needs an operator.
- **Anomaly detection is a heuristic, not an alarm.** The rolling-MAD score is uncalibrated, has no
  persistence, no hysteresis and no evaluation against injected spikes; treat a flag as a question.
- **Replay depends on upstream.** Wikimedia must still serve the cursor; USGS exposes one rolling hour.
  Neither completeness nor gap-freedom is proven.
- **USGS accounting is local.** `unknown_loss_batches` counts uncertain batches, not lost events, and
  a failed poll can lose records that disappear before the next attempt.
- **The detector has known bad regions.** Period jitter ≥0.6, batches of 2 events, spread/period 0.25,
  rate ratios ≥64, sparse rates ≤0.1 events/s and the definitional 900 s boundary all produce
  `UNKNOWN` or a mixed answer by design. `UNKNOWN` is a legitimate result, not a failure.
- **Long classification latency.** A batch-classified source can take hours of data time to commit a
  label, and a decaying schedule can flap before settling.
- **Truthfulness constraints are deliberate.** Bronze retention is an eligibility window, hashes prove
  integrity rather than authenticity, and `/health`'s `degraded` means "recent acknowledgement and
  broker metadata only", not health. `/health/snapshot` is the typed view that separates
  probe-derived component states from that summary.

---

## Repository map

```
src/livelens/        contract, adapters, pipeline, silver, health, anomaly, api, replay, detector
tests/               210 stdlib unittest tests (+ adversarial and real-capture fixtures)
frontend/            React/Vite dashboard, 13 node tests, build + a11y scripts
scripts/             evaluation, verification and local-run entry points
docs/                spec, ADRs, contracts, runbook, evidence index, backlog
evidence/            immutable raw output for every claim above
design-system/       tokens and style tile produced before the UI
```

Start with [`docs/MASTER_SPEC.md`](docs/MASTER_SPEC.md), then
[`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md) for what "done" means,
[`docs/EVIDENCE.md`](docs/EVIDENCE.md) for what each number does and does not support, and
[`STATUS.md`](STATUS.md) for where the build actually stands.
