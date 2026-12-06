# LiveLens

**Status: V1 Preview.** Thirteen of fourteen acceptance criteria are met; the anomaly false-alarm
target (AC-V1-10) is measured and missed, and the preview is released with that as a stated
exception. Release hash `6e44d3c`, tag `v1.0.0-rc.1`, CI run
[47681112656](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47681112656). Read the
[**V1 Preview release note**](docs/PREVIEW_RELEASE_V1.md) for the exception, the measured numbers and
the full limitations list.

LiveLens is a small real-time data-engineering and observability platform for public event feeds. It
ingests three source types, admits every record through a frozen contract, keeps the raw envelope in
Kafka, and projects an idempotent SQLite store that a read-only API and a four-screen dashboard
query. Every claim on this page names the command that produced it and the file holding its raw
output.

Nothing on the default path costs money, needs an API key, calls an LLM, or sends telemetry.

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

Control plane and data plane are separate: the classifier sees stored ingest timestamps and can never
touch a connection, and a 10,000-event run with 21 forced label flips kept sent = consumed = inserted
= distinct `event_id` (`evidence/label_flip_invariants_10k_2026-12-06.log`). Bronze is append-only
before classification; a malformed or oversized frame stops the source at its last acknowledged
cursor and lands bounded metadata in a quarantine topic.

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

## The four screens

React/Vite, light / dark / system from one semantic token set; every value on a screen comes from the
read-only API or a hash-verified replay, never a timer or a guess.

- **Overview** — recorded activity, window counts and a probe-derived health summary, with provenance
  in a secondary section below the analytics.
- **Pipeline Health** — every component the API can check, drawn as data edges (solid) and control
  edges (dashed) with the evidence behind each node's state.
- **Source Inspector** — how one source delivers data and what the classifier inferred from arrivals
  alone, with event-time windows labelled apart from arrivals.
- **Alerts** — anomaly score versus the threshold line over recorded windows, with the method and its
  limitations in expandable sections; a flag is a question, not an incident.

## Quickstart

Requirements: Python 3.12, Docker with Compose, Node 22+ for the dashboard, and network access to
install packages and reach the public feeds.

```sh
python3 -m venv ~/.capy/work/venvs/livelens-b
~/.capy/work/venvs/livelens-b/bin/pip install -r requirements.txt

LIVELENS_PROJECT=mylens \
LIVELENS_API_PORT=8000 \
LIVELENS_KAFKA_PORT=9192 \
LIVELENS_SOURCE=none \
~/.capy/work/venvs/livelens-b/bin/python scripts/local_up.py
```

One supervisor starts the broker, the consumer, the read-only API **and the dashboard** as an
isolated compose project, checks the ports are free, runs `npm ci` on a fresh checkout, prints the
dashboard URL once it answers, and stops everything on Ctrl-C. `--no-dashboard` is headless;
`--status` prints component state plus live probes; `--down` stops and preserves the volume;
`--remove-volumes` deletes it. Add a source with `LIVELENS_SOURCE=wikimedia` (plus
`LIVELENS_USER_AGENT`) or `LIVELENS_SOURCE=usgs`.

Expected timing on an 8 vCPU laptop, measured from a fresh clone: `/health/snapshot` answers at
**29 s** and the dashboard at **33 s**. The same command under a hard 4 GiB cgroup cap (swap off,
broker capped at 1024 MiB) answers `/health` at 19 s and the dashboard 5 s later, 81 s end to end,
peaking at **654 MiB of 4096**
([`evidence/one_command_dashboard_check_2026-12-06_b.log`](evidence/one_command_dashboard_check_2026-12-06_b.log),
[`evidence/4gb_start_2026-12-06_b.log`](evidence/4gb_start_2026-12-06_b.log)). Full flag and
environment reference: [`docs/LOCAL_RUN_CONTRACT.md`](docs/LOCAL_RUN_CONTRACT.md).

A two-minute recorded walkthrough that needs no Docker is in
[`docs/DEMO_2MIN.md`](docs/DEMO_2MIN.md); run it with `bash scripts/demo_2min.sh`.

## Reproducible evidence path

Every number below is a command that ran in this repository; the file holds its raw output.

- **Suites.** `PYTHONPATH=src python3 -m unittest discover -s tests` → 235 tests, `OK (skipped=5)`
  (the 5 skipped are broker-guarded). `cd frontend && npm ci && npm test && npm run build` → 41
  frontend tests, `tsc` and `vite build` clean. `python3 scripts/design_check.py` → token parity and
  WCAG AA contrast PASS.
- **Replay determinism.** `--runs 3` produces one digest `d10db6c6…` from three independent
  projections ([`evidence/replay_determinism_2026-12-06.log`](evidence/replay_determinism_2026-12-06.log)).
  The static replay is re-verifiable with
  `PYTHONPATH=src python3 scripts/verify_demo_replay.py --directory evidence/demo_replay_usgs_verified_2026-12-06`.
- **Anomaly evaluation.** `python3 scripts/evaluate_anomaly_heldout.py` reproduces the frozen v2
  held-out numbers (false alarms 0.83 / 1.05 / 0.97 per 1,000, upper 95% 1.30 / 1.57 / 1.46, +5σ
  recall 100%, delay 0); see [`docs/ANOMALY_ESTIMATOR.md`](docs/ANOMALY_ESTIMATOR.md).
- **Visual capture harness.** `frontend/scripts/replay-check.mjs` (and the sibling `*-check.mjs`
  scripts) drive headless Chrome over the DevTools protocol to assert banners, tables and axe
  results, and write PNGs; the four-screen renders live in `evidence/gnar18-*.png`.
- **CI.** `.github/workflows/ci.yml` runs both suites, the design/a11y checks and both dependency
  audits, plus a second job that replays against a real KRaft broker; every step is a stored log.

## What this does not do

- It is not production telemetry, not a hosted service, and not a capacity plan.
- It is not an accuracy claim on real feeds and not a calibrated confidence. The 4 GiB figure is a
  cgroup cap on an 8 vCPU / 15.4 GiB host, not a physical 4 GB machine.
- It does not meet the anomaly false-alarm target; the estimator is ~10× better than the original
  20-window MAD but still above 1 per 1,000 on the upper bound. A flag is a question, not an alarm.
- Real-feed results are conformance, not accuracy: labels share the detector's cut-offs.
- It is not exactly-once, effectively-once or lossless. Kafka is single-node (replication factor 1)
  and the SQLite projection accepts one consumer; there is no failover.
- It has no CSV egress isolation — the trust boundary is file content, not network reach. Publish
  only to a broker the operator controls; the broker endpoint is operator configuration.
- It is not WCAG 2.2 AA conformance. Automated axe scans report zero violations on the audited
  states, but there is no screen-reader pass and no independent accessibility review.
- The detector has named bad regions (period jitter ≥0.6, two-event batches, spread/period 0.25,
  rate ratios ≥64, sparse rates ≤0.1 events/s, the 900 s boundary) where `UNKNOWN` is correct.
- Replay determinism is proven on synthetic input; there is no live-feed completeness or crash
  (`kill -9`) equivalence proof.

The complete list, with evidence, is in the [V1 Preview release note](docs/PREVIEW_RELEASE_V1.md)
and [`docs/RELEASE_CANDIDATE_V1.md`](docs/RELEASE_CANDIDATE_V1.md).

---

## Repository map

```
src/livelens/        contract, adapters, pipeline, silver, health, anomaly, api, replay, detector
tests/               stdlib unittest suite (+ adversarial and real-capture fixtures)
frontend/            React/Vite dashboard, node tests, build and a11y scripts
scripts/             evaluation, verification, demo and local-run entry points
docs/                spec, ADRs, contracts, runbook, evidence index, backlog
evidence/            immutable raw output for every claim above
design-system/       tokens and style tile produced before the UI
```

Start with [`docs/MASTER_SPEC.md`](docs/MASTER_SPEC.md), then
[`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md),
[`docs/EVIDENCE.md`](docs/EVIDENCE.md), and [`STATUS.md`](STATUS.md).
