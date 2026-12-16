# LiveLens

**Status: v1.0.0 (stable portfolio release).** Tag `v1.0.0`, commit
`976603b20b296d80af9fbe1b8baffba0ea8b8e56`, live at **https://livelens.pages.dev**. This ships the
public product surface on top of the core pipeline previously tagged `v1.0.0-rc.1` (`6e44d3c`), with
one stated exception: the anomaly false-alarm target (AC-V1-10) is measured and missed, and shipped
as-documented rather than rounded away. Read the
[V1 release record](docs/PREVIEW_RELEASE_V1.md) for the measured numbers and
[docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) for the one consolidated honest list. Active
development is paused pending real-user feedback.

LiveLens is a small, local-first data-engineering and observability platform that takes events from a
real public feed, carries them through a broker into Bronze, cleans them into Silver, aggregates them
into Gold, and serves the result through a read-only API and dashboard. It is a demonstration of
data-engineering judgement, not a hosted product: nothing on the default path needs an account, an API
key, an LLM, or money. It shows the whole journey of live data and says plainly what happens when a
stage breaks, reporting its own delivery semantics and limits instead of hiding them.

**Live site:** https://livelens.pages.dev — the public walkthrough: landing, playground, architecture
checker and a recorded run. The engineering workspace is local-only (see below).

## Two experiences

LiveLens is two products in one bundle, and they have different runtime needs.

- **The public experience** — a static, backend-free bundle served at https://livelens.pages.dev:

  | Route | What it does | Network |
  |---|---|---|
  | `/` (landing) | Positioning and the five-stage architecture; no invented numbers | none |
  | `#playground` | Deterministic client-only simulator: normal, source failure, quarantine, backlog; play/step/speed; records labelled RECORDED or SYNTHETIC | none |
  | `#playground/architecture` | Form over a versioned 10-rule architecture checker with starter designs; conceptual, not a deployment plan | none |
  | `#replay` | A hash-verified recorded USGS run rendered read-only, clearly marked NOT LIVE | the three replay JSON artifacts only |

  The landing page, playground and checker make no network request and need no Docker, Kafka, account
  or credential.
- **The engineering workspace** — the `#home`, `#overview`, `#pipeline`, `#sources`, `#quarantine`, …
  screens. They read `/api/*` and recorded artifacts, so the workspace **requires the local runtime**.
  It is **local-only by design**: the public host ships only the static bundle and the three approved
  replay JSON artifacts, and never the control plane, runtime databases or credentials. On the public
  site those screens open a local-setup panel with the start commands rather than inventing numbers.
  To run it yourself:

  ```sh
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
  LIVELENS_PROJECT=mylens LIVELENS_API_PORT=8000 LIVELENS_KAFKA_PORT=9192 LIVELENS_SOURCE=none \
    .venv/bin/python scripts/local_up.py
  ```

  `scripts/local_up.py` starts the FastAPI control plane, the SQLite projection, the replay artifact
  server and the dashboard (plus Kafka when a source is enabled), then stops everything on Ctrl-C.

## The five-stage journey

Every source, live or simulated, is described with the same five stages, and the playground and the
workspace render this one model.

1. **Collect** — a source adapter pulls events from a feed and passes every one on, including the bad
   ones, so nothing is silently dropped before it can be counted.
2. **Store** — each raw payload is kept unchanged on the broker and in Bronze, so the original record
   survives for replay and audit.
3. **Clean** — records are parsed, validated against a frozen contract and deduplicated into Silver;
   rejected rows are quarantined with a reason code, not discarded.
4. **Analyse** — accepted records are aggregated into time windows and scored into Gold, with the
   method's limits stated where the numbers are shown.
5. **Deliver** — a read-only API and dashboard serve the aggregates and the evidence behind each
   state, and name which stage failed and what still works downstream.

Each stage reports one of five states: **green Working**, **amber Degraded** (affected through its
input but still functioning), **red Failed** (its own failure only), **grey Unknown**, and neutral
**Inactive**.

## Quickstart

### Public experience — nothing beyond Node

```sh
cd frontend
npm ci
npm run dev      # open the printed URL: / is the landing page, #playground the sandbox
```

A production static build is `npm run build` (output in `frontend/dist/`); hosting commands and the
subpath build are in [docs/STATIC_DEPLOY.md](docs/STATIC_DEPLOY.md). The landing page and playground
work with no backend; only the workspace screens need the runtime below.

### Engineering workspace — the local runtime

Requirements: Python 3.12, Docker with Compose, Node 22+ for the dashboard, and network access for
package installs and the public feeds.

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
LIVELENS_PROJECT=mylens LIVELENS_API_PORT=8000 LIVELENS_KAFKA_PORT=9192 LIVELENS_SOURCE=none \
  .venv/bin/python scripts/local_up.py
```

One supervisor starts the broker, the consumer, the read-only API **and the dashboard** as an isolated
compose project, checks the ports are free, runs `npm ci` on a fresh checkout, prints the dashboard URL
once it answers, and stops everything on Ctrl-C. `--no-dashboard` is headless; `--status` prints
component state plus live probes; `--down` stops and preserves the volume; `--remove-volumes` deletes
it. Add a source with `LIVELENS_SOURCE=wikimedia` (plus `LIVELENS_USER_AGENT`) or `LIVELENS_SOURCE=usgs`.

Expected timing on an 8 vCPU laptop, measured from a fresh clone: `/health/snapshot` answers at
**29 s** and the dashboard at **33 s**. The same command under a hard 4 GiB cgroup cap (swap off,
broker capped at 1024 MiB) answers `/health` at 19 s and the dashboard 5 s later, 81 s end to end,
peaking at **654 MiB of 4096**
([`evidence/one_command_dashboard_check_2026-12-06_b.log`](evidence/one_command_dashboard_check_2026-12-06_b.log),
[`evidence/4gb_start_2026-12-06_b.log`](evidence/4gb_start_2026-12-06_b.log)). Full flag and
environment reference: [`docs/LOCAL_RUN_CONTRACT.md`](docs/LOCAL_RUN_CONTRACT.md).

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

  FE["React + Vite dashboard<br/>Workspace home · Overview · Pipeline Health · Data Explorer<br/>Sources · Quarantine · Data quality · Consumer & recovery · Alerts · Recorded runs<br/>light / dark / system, projection, fixture and replay modes"]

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

## The public surfaces and the workspace

### Public surface — no backend

- **Landing (`/`)** — the positioning and the five-stage architecture, built from one reusable stage
  component; a backend-free entry page. Its numbers, if any, are labelled example/recorded/live and it
  states none itself.
- **Playground (`#playground`)** — a deterministic, client-only simulator with four scenarios:
  *normal processing*, *source connection failure*, *invalid and duplicate records*, and *processing
  backlog*. Play / Pause / Resume / Reset / Step, 0.5×–2× speed, five stage cards with purpose,
  technology, state, simulated counts and evidence, and per-step records labelled **RECORDED** (with
  the capture path) or **SYNTHETIC** (never shown as real). The seeded engine makes the same scenario
  and step always produce the same output; see [docs/PLAYGROUND_SCENARIOS.md](docs/PLAYGROUND_SCENARIOS.md).
- **Architecture checker (`#playground/architecture`)** — a backend-free form over a versioned
  10-rule set (`frontend/src/playground/architecture-rules.v1.json`) with four loadable starter
  designs. Findings are error / warning / recommendation / passed / insufficient-information /
  not-applicable, each expandable to the values it used, with computable-only resource estimates and
  no score. It is a conceptual check, not a deployment plan and not a guarantee.

### Workspace — needs the local runtime

React/Vite, light / dark / system from one semantic token set; every value on a screen comes from the
read-only API or a hash-verified replay, never a timer or a guess. The rail holds: **Workspace home**
(idle / active / failure from real control-plane state), **Overview**, **Pipeline Health**,
**Data Explorer** (Bronze/Silver/Gold, filters, safe CSV export), **Sources** (add / validate / preview
/ start / pause / resume / disconnect / remove), **Quarantine and dead letters**, **Data quality**,
**Consumer & recovery** (both render "not measured" where the API has no value), **Alerts** (anomaly
score versus the frozen threshold; a flag is a question, not an incident), **Recorded runs**
(hash-verified replay), and per-source **Source detail**.

## Reproducible evidence path

Every number below is a command that ran in this repository; the file holds its raw output.

- **Suites.** `PYTHONPATH=src python3 -m unittest discover -s tests` → 312 tests, `OK (skipped=5)`
  (the 5 skipped are broker-guarded). `cd frontend && npm ci && npm test && npm run build` → 136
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
  results, and write PNGs; the surface renders live in `evidence/polish_2026-12-14/`.
- **Release gate.** `cd frontend && npm run gate:release` builds the production bundle once, serves it
  with `vite preview` against a seeded local control plane and the recorded replay artifacts, then
  runs the maintained browser harnesses in sequence: capture identity, playground scenarios and
  playback, checker rules, responsive overflow and desktop panes, workspace hierarchy, accessibility
  and contrast, design-system parity, and the motion/loading system. It exits non-zero with a summary
  if any harness fails. Nothing leaves localhost — no broker, no external service, no secret.
- **CI.** `.github/workflows/ci.yml` runs both suites, the design/a11y checks and both dependency
  audits, plus a second job that replays against a real KRaft broker; every step is a stored log.

## Limits (measured)

These are measured ceilings, not promises. Full method, environment and per-track verdicts are in
[docs/PERFORMANCE_LIMITS.md](docs/PERFORMANCE_LIMITS.md); raw evidence is under `evidence/scalability/`.

- **Frontend HTTP:** ~12–14k req/s warm from one server process; p95 ≤300 ms to 4,000 users.
- **Pipeline:** ~38–39 events/s sustained Bronze→Silver before the broker backlog grows (no loss).
- **API:** ~2 req/s and 8 in flight per process, capped by the `RequestBudget` design limit.

**Caveat:** every number is from **one laptop** (Intel i5-10310U, 4C/8T), not a cluster or a CDN. The
API and pipeline limits are application-design limits that move with a code change; the frontend HTTP
limit is a single-process limit that moves with horizontal scale-out. None of this is a capacity claim
for the public site, which serves only the static bundle and three replay artifacts.

## What this does not do

The complete, itemised list lives in [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md). In short:

- It is not production telemetry, not a hosted service, and not a capacity plan.
- It is not an accuracy claim on real feeds and not a calibrated confidence.
- The 4 GiB figure is a cgroup cap on an 8 vCPU / 15.4 GiB host, not a physical 4 GB machine.
- The anomaly estimator is ~10× better than the original 20-window MAD but still above the ≤1 per
  1,000 target; a flag is a question, not an alarm.
- It is not exactly-once, effectively-once or lossless; Kafka is single-node (replication factor 1)
  and the SQLite projection accepts one consumer.
- It is not WCAG 2.2 AA conformance; automated axe scans report zero violations on the audited states,
  but there is no screen-reader pass and no independent accessibility review.
- The playground is a hand-authored simulation and makes no delivery claim; the checker is a
  conceptual rule check, not a deployment plan.

The release-gate record and per-criterion status are in
[`docs/PREVIEW_RELEASE_V1.md`](docs/PREVIEW_RELEASE_V1.md) and
[`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md).

---

## Repository map

```
src/livelens/        contract, adapters, pipeline, silver, health, anomaly, api, replay, detector, mcp
tests/               stdlib unittest suite (+ adversarial and real-capture fixtures)
frontend/            React/Vite dashboard, node tests, build and a11y scripts
frontend/src/playground/  deterministic scenario engine and architecture checker
scripts/             evaluation, verification, demo and local-run entry points
docs/                spec, ADRs, contracts, runbook, evidence index, backlog
evidence/            immutable raw output for every claim above
design-system/       tokens and style tile produced before the UI
```

Start with [`docs/PRODUCT_OVERVIEW.md`](docs/PRODUCT_OVERVIEW.md) for the narrative, then
[`docs/MASTER_SPEC.md`](docs/MASTER_SPEC.md),
[`docs/ACCEPTANCE_CRITERIA.md`](docs/ACCEPTANCE_CRITERIA.md),
[`docs/EVIDENCE.md`](docs/EVIDENCE.md), and [`STATUS.md`](STATUS.md).
