# Known limitations — the honest list

One consolidated list of everything LiveLens does not do, does not prove, or proves only inside a
narrow scope. Each item states what a reader should **not** assume. The measured release record is
[`PREVIEW_RELEASE_V1.md`](PREVIEW_RELEASE_V1.md); per-criterion status is
[`ACCEPTANCE_CRITERIA.md`](ACCEPTANCE_CRITERIA.md). Nothing here is rounded toward the flattering
side, and no item may be edited to read better than the evidence behind it.

---

### 1. The anomaly false-alarm target is measured and missed

AC-V1-10 targets **at most 1 false alarm per 1,000 scored windows**. The shipped estimator **v2**
(config hash `1c6a8834334bf7e0`: 3σ-clipped standard deviation, 120-window maximum baseline,
60-window minimum, c4 small-sample correction, 3.5σ two-sided threshold) misses it on the upper 95%
confidence bound at every tested mean:

| Mean events/window | False alarms / 1,000 | Upper 95% | +5σ recall | Precision |
|---|---|---|---|---|
| 25 | 0.83 | 1.30 | 100% | 0.87 |
| 250 | 1.05 | 1.57 | 100% | 0.91 |
| 2,500 | 0.97 | 1.46 | 100% | 0.89 |

For comparison the original 20-window MAD measured 11.3–11.8 false alarms per 1,000. A
pre-registered v3 was rejected by the same upper-bound rule. The first **60 windows** after any start
or restart are `insufficient_baseline` and never scored.

**Do not assume** the alert panel is calibrated, that a flag is an incident, or that the score is a
probability. A flag is a question, not an alarm. Evidence:
`evidence/anomaly_evaluation_heldout_2026-12-06.md`,
`evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`, [`ANOMALY_ESTIMATOR.md`](ANOMALY_ESTIMATOR.md).

### 2. The 4 GiB figure is a cgroup cap, not a 4 GB machine

The measured run puts the host processes in a `systemd` scope with `MemoryMax=4G`, swap disabled and
the broker capped at 1024 MiB. It peaks at **654 MiB of 4096** on an **8 vCPU / 15.4 GiB** host.

**Do not assume** a run on a physical 4 GB box, low-core machine or constrained cloud instance has
been tested. It shows the stack *fits* inside 4 GiB; it does not show it runs on a 4 GB machine.
Evidence: `evidence/4gb_start_2026-12-06_b.log`.

### 3. Detector and calibration scope

Every detector accuracy figure is on synthetic data and is true by construction. Calibration is
stated as **"not demonstrated"** because the held-out suite has zero strict errors. The confidence
value is an uncalibrated heuristic score. The detector has **named bad regions** — period jitter ≥0.6,
two-event batches, spread/period 0.25, rate ratios ≥64, sparse rates ≤0.1 events/s, and the 900 s
boundary — where `UNKNOWN` is the correct answer.

**Do not assume** the detector generalises to arbitrary real traffic or that a non-`UNKNOWN` label is
always right. Evidence: `evidence/detector_eval_heldout.md`, `evidence/stress_sweep.md`,
[`DETECTOR_EVAL.md`](DETECTOR_EVAL.md).

### 4. Real-feed results are conformance, not accuracy

The nine labelled windows (3 STREAMING / 3 MICRO_BATCH / 3 BATCH) come from captures labelled by a
written rule that **shares the detector's cut-offs**; the frozen detector agrees 9/9. That is agreement
on one day's bounded windows, not independent ground truth.

**Do not assume** 9/9 means "correct on real feeds". It is a conformance check against labels that
were not independent of the thing being checked. Evidence:
`evidence/real_feed_classification_2026-12-06.md`, [`REAL_FEED_VALIDATION.md`](REAL_FEED_VALIDATION.md).

### 5. CSV is a trust boundary with no egress isolation

An uploaded file is validated whole under caps (1 MiB, 1,000 rows, 64 columns, 4,096-character
fields), written to a digest-named `0600` spool with `O_EXCL` under a crash-released lock, and
published only with operator confirmation. It is **not** isolated from the network: an internal Docker
network was able to reach a host-gateway listener during testing.

**Do not assume** a CSV upload is sandboxed, or that publishing can only reach a safe endpoint. Publish
only to a broker the operator controls; the broker endpoint is operator configuration, never derived
from input or from a file. Evidence: `evidence/csv_spool_2026-12-06.log`, [`DATA_SOURCES.md`](DATA_SOURCES.md).

### 6. Per-source consumer lag is not measurable on the default path

The consumer-lag and recovery views read a configured evidence file (`LIVELENS_V3_EVIDENCE`); with no
such file they return `available: false` and the screen renders **"not measured"**. The product has no
live broker lag query on the default path.

**Do not assume** a blank lag value means zero lag, or that the Consumer & recovery screen reflects
the live broker. It says "not measured" precisely because it cannot measure it here. Source:
`src/livelens/api_v3.py` (`/consumer-lag`, `/recovery`), `evidence/gnar37_workspace_2026-12-14.md`.

### 7. Dead-letter and data-quality screens are evidence-backed, not live snapshots

The Quarantine screen reads the local `quarantine` table; the Data quality screen reads counts from
the local `events` and `quarantine` tables and the `consumer_health` row. They show what the local
projection recorded. Broker retention may differ from what the projection kept, and pre-Bronze
quarantine keeps only a reason code and digest, never payload bytes.

**Do not assume** the dead-letter screen can replay a rejected frame — it cannot, because the payload
was never stored — or that its counts equal what is on the broker. Evidence:
`src/livelens/api_v3.py` (`/dead-letters`, `/data-quality`), `docs/DELIVERY_SEMANTICS.md`.

### 8. The schema registry is not started by default

Apicurio Registry 3.3.6 is defined in `docker-compose.local.yml` under the `registry` profile and is
**not** brought up by the default one-command start. The admission gate uses a frozen JSON Schema
bundled in the repository, not a live registry lookup.

**Do not assume** a default run has a registry, schema-evolution enforcement, or a registry-backed
contract. Evidence: `docker-compose.local.yml` (`profiles: ["registry"]`),
`docs/adr/ADR-001-broker-and-registry.md`.

### 9. There is no screen-reader pass

axe-core reports zero WCAG A/AA violations across the audited screens, states and both appearances, and
a painted-surface contrast probe measures real rendered text colours. But there is **no**
screen-reader transcript and **no** whole-state audit with assistive technology.

**Do not assume** the product has been used with a screen reader or verified for one. Evidence:
`evidence/web_quality_2026-12-07.md`, `evidence/polish_2026-12-14.md`.

### 10. Automated accessibility scans are not WCAG conformance

Zero axe violations is a scan result. It is **not** a WCAG 2.2 AA conformance claim, and there is no
independent accessibility review.

**Do not assume** "axe: 0" means "accessible". It means the automated rules found nothing on the states
that were scanned. Evidence: `evidence/web_quality_2026-12-07.md`.

### 11. Single-node, single-consumer design

Kafka runs at replication factor 1; the SQLite projection accepts one consumer; there is no failover.
State is capped at 100,000 events and 100,000 quarantine rows and never expires; dedup state is
permanent. The API's request budget is per process; there are no distributed rate limits.

**Do not assume** high availability, horizontal scale, or exactly-once / effectively-once / lossless
delivery. No end-to-end delivery guarantee is claimed; the only measured behaviour is offset
commit/re-delivery around the broker. Evidence: `docs/DELIVERY_SEMANTICS.md`,
`evidence/label_flip_invariants_10k_2026-12-06.log`.

### 12. Spark is opt-in and its limits are measured

Spark is an extra (`requirements-spark.txt`, `scripts/spark_stream.py`), never imported by
`scripts/local_up.py`, the tests, or the CI `verify`/`replay` jobs. On a 12,000-record Bronze fixture
it processed ~222 events/s and finished the whole run in 67.7 s including JVM start; peak driver RSS
1.17 GiB. It is **not** deployed to Azure or Databricks.

**Do not assume** the default pipeline uses Spark, or that the Spark throughput numbers transfer to a
real cluster. Spark exists to show a measured equivalence and its limits, not as the product path.
Evidence: `evidence/spark_benchmark_2026-12-06.md`, `evidence/spark_equivalence_2026-12-06.md`,
`docs/adr/ADR-005-spark-runtime.md`.

### 13. The playground is a hand-authored simulation

The playground at `#playground` is a client-only, seeded simulation. It never calls the API, and every
stage count and state is fabricated and labelled `simulated`. Records are copied from real captures
(RECORDED) or fabricated (SYNTHETIC), but the timeline, queue depths and per-stage counts are not
measured.

**Do not assume** the playground runs the pipeline, that its counts are real, or that a green stage in
the sandbox is evidence a source is healthy. It makes **no delivery claim**. Evidence:
`docs/PLAYGROUND_SCENARIOS.md`, `frontend/src/playground/scenarios.ts`.

### 14. The architecture checker is conceptual

The checker at `#playground/architecture` evaluates a described design against a versioned rule set
using user-supplied inputs and computable-only resource estimates. It is not a deployment plan, not a
sizing tool, and not a guarantee; it shows no score.

**Do not assume** a "passed" design will run at the stated rate, or that an "error" is impossible to
deploy — it is a rule of thumb expressed as a versioned check. Evidence:
`evidence/architecture_checker_2026-12-14.md`,
`frontend/src/playground/architecture-rules.v1.json`.

## V2 Phase 2D — Flume surfaces and V1 parity (GNAR-83, 2026-12-29)

The V2 branch (`v2`, PR #68) replaces the landing, adds the pipeline laboratory at `#lab`, the
onboarding flow at `#onboarding` and the Engineering Workspace at `#ws`. The remaining V1 screens
keep their V1 markup and are reachable. The parity matrix is `docs/V2_PARITY_MATRIX.md`.

### 15. V1 hashes that now open the V2 workspace

`#home`, `#overview`, `#quarantine` and `#alerts` are rewritten client-side to `#ws` (and its
views) before route resolution. `#sources`, `#pipeline`, `#quality`, `#consumers`, `#replay`,
`#source?id=`, `#explore`, `#playground` and `#playground/architecture` are not folded and still
render their V1 screens — `#sources` carries the add / validate / preview form and `#explore` the
record detail and CSV export.

**Do not assume** every V1 bookmark renders the same V1 screen as before. The V2 views carry the
same API contracts but not every V1 control: see the named gaps below.

### 16. V2 gaps against V1

- **Source creation, validate and preview** — the V2 sources view has the lifecycle controls
  (start, pause, resume, disconnect); the add / validate / preview form is the V1 `#sources` screen,
  kept reachable at that hash.
- **Explore record detail and CSV export** — the V2 explore view lists records and the schema;
  the V1 record detail panel and export link are not rebuilt. `#explore` is therefore **not**
  folded: the V1 screen stays reachable for that path.
- **Data journey component graph** (`#pipeline`) — V2 shows the five-stage health table; the full
  component graph stays V1.
- **Data quality, consumer/recovery, recorded-run detail and the architecture checker** — kept V1
  screens, linked from the V2 rail/header, not rebuilt in the Flume identity.
- **V2 analytics windows** are 15/60/240 minutes; V1's 1H/6H/24H selector and anomaly chart are
  not carried over.

### 17. V1 browser harnesses: disposition after the fold

The V1 release gate (`frontend/scripts/gate-release.sh`) runs six harnesses on the V2 tree:
`landing-harness.mjs` (rewritten for the V2 landing), `architecture-harness.mjs`,
`responsive-harness.mjs`, `workspace-hierarchy-harness.mjs` (rewritten for `#ws`),
`a11y-check.mjs` and `design-consistency-harness.mjs`. Three V1 harnesses were moved off the
surfaces V2 replaced and now cover the V1 screens that remain (`#pipeline`, `#quality`,
`#consumers`, `#replay`, `#source`, `#playground`, `#playground/architecture`).

Two V1 harnesses are **retired** because the markup they asserted no longer exists in the product:

- `playground-harness.mjs` asserted the V1 landing hero demo (`.hero-demo`, `[data-event-slot]`);
  the V2 landing and the `#lab` laboratory replace it. Coverage: `phase2a-harness.mjs` (mechanism
  geometry, reduced motion, both renderers), `landing-harness.mjs`, `phase2b-harness.mjs` (110
  checks, scenario playback, both renderers).
- `motion-loading-harness.mjs` asserted the V1 shell's `.route-content` / `.public-nav` route
  entrance; the V2 surfaces use the Flume chrome. Coverage: `phase2a-harness.mjs` (reduced motion
  holds the scene still), `phase2d-harness.mjs` (axe, reduced motion, no console errors on every
  V2 route) and the Lighthouse CLS budget (≤0.02 per public route, `evidence/v2_phase2d_2026-12-29.md`).

Also retired: `workspace-harness.mjs` (V1 workspace DOM), superseded by
`workspace-hierarchy-harness.mjs`, which drives the same six views through the V2 rail at two
themes × two viewports.

## V2 release candidate (GNAR-83, 2026-12-30)

### 18. Release-candidate limits found while accepting the candidate

- **An upstream SSE drop ends the local run.** In the clean-install acceptance the Wikimedia
  `recentchange` stream dropped mid-run after ~31 minutes (`http.client.IncompleteRead` in
  `src/livelens/pipeline.py` `frames`), the source adapter exited with code 1, and
  `scripts/local_up.py` — which stops whenever a supervised child dies — took the whole stack down
  with it. Nothing was lost (the projection kept all 44,780 records) and the failure was loud, but
  it does not reconnect on its own. This is V1 ingestion behaviour, unchanged by the V2 branch.
  Workaround: restart the run; the data directory is preserved.
- **The workspace runs long-lived reads against SQLite on every poll** — during the soak the API
  process stayed at ~37–39 MB RSS while the projection grew past 54,000 records; the numbers are in
  `evidence/v2_rc_acceptance_2026-12-30.md`.
- **V1 colour-contrast cases are pre-existing.** `a11y-check.mjs` records colour-contrast findings on
  the V1 `#quality`, `#consumers` and `#pipeline` screens. Running the same harness against the
  `v2` base build (`origin/v2`) produced the same class of findings (14 cases there, 11 on this
  branch), so they are V1 styling, not introduced by the V2 integration. They are recorded, not
  fixed here.
- **Simulated, recorded and live data remain separated** by labels: the laboratory and landing say
  SIMULATED, the recorded run says RECORDED · NOT LIVE and makes no `/api` call, and the workspace
  readings carry "operator configured; not verified from records".

### 19. A full Silver store blocks the local run

At the 100,000-record Silver capacity the consumer exits (`Silver capacity reached; offset not
committed`) and `scripts/local_up.py` stops the API with it, so the workspace is unreachable until
the store is cleared (`local_up.py --down --remove-volumes` or a new `LIVELENS_LOCAL_ROOT`). This
is the documented retention behaviour ("no automatic expiry; consumption stops at capacity") and the
supervisor's rule for any dead child, not a V2 change. Observed during the release-candidate
acceptance (`evidence/v2_rc_acceptance_2026-12-30.md`, finding F2).

## QA #2 round (GNAR-89, 2026-12-31)

### 20. The consumer runs behind the live feed — a V1 capacity limit, not a V2 regression

Independent QA #2 measured the ingestion rate on the release candidate (60-minute soak, real
Wikimedia feed, clean root): **+32,331 events ≈ 542 events/min** during the soak and **~1,352
events/min** on a quiet stack with no sampler and light API polling, against a feed of **~2,400
events/min**. Zero quarantine rows, zero consumer errors, no loss and no duplicates; the consumer
process grew 85 → 154 MB and the API stayed at ~36–40 MB. After a broker restart the newest
consumed record was 65–85 minutes behind wall clock and the workspace freshness card read "71.3
minutes since the last ingest" while the consumer was working.

This is the documented V1 write model, not something the V2 branch introduced: the consumer
commits each event to the rollback-journal SQLite projection with `synchronous=FULL` (three
synchronous commits per event — event, heartbeat, progress), which was already measured at ~38–39
events/s (~2,300/min peak, ~1,350/min typical) on V1. The only V2 changes to that path are
additive resilience: a longer busy timeout on the writer (`timeout=15`, `PRAGMA busy_timeout`) and
the SSE reconnect in `pipeline.py`. `git diff v1.0.0..HEAD -- src/livelens/silver.py` shows no
change to the commit model.

What is **not** true is that the workspace measures the gap: it reads the newest *stored* record
(its own consumed position), not the producer's clock. The freshness card now says so in words.
Fixing the rate itself would mean changing the commit model (batched commits, or WAL) — a storage
decision that needs the founder's sign-off (backlog item V2-01) and is not taken here.

### 21. Restarting after a broker outage needs `--down` first

If the Kafka container dies, the broker probe reports `unavailable` for a few seconds and
`scripts/local_up.py` (which stops whenever a supervised child dies) then stops the stack. The
broker container can be left running while the API side is down, so a plain restart refuses with
`LIVELENS_KAFKA_PORT=<port> is already in use`. Exact steps:

```
scripts/local_up.py --down
docker start <project>-kafka        # or: scripts/local_up.py brings its own broker up
scripts/local_up.py                 # same LIVELENS_PROJECT / LIVELENS_LOCAL_ROOT
```

`--down` releases the ports and leaves the data root intact; the restart resumes from the
committed broker offset (no loss, no duplicates — verified by QA #2: 38,647 → 38,975 events,
`count = count(distinct event_id)`).

### 22. Reads under write contention

API reads and the consumer's per-record commits exclude each other on the rollback-journal
projection. QA #2 measured `GET /health` returning `503 {"detail":"projection unavailable"}` in 6
of 10 probes at one moment, 8 of 53 soak samples overall, with latency up to 11.6 s, and one
unhandled `500` on `/api/v3/dead-letters`. The read path now goes through one bounded helper
(`src/livelens/readpath.py`): a 0.15 s lock wait per attempt, three short re-attempts (worst case
~0.8 s), then a clean `503` with `Retry-After: 1`. The workspace treats a busy runtime as busy,
not as unconfigured or unreachable: it retries the probe three times on a short backoff before
concluding anything, and never shows the local-setup screen on a single failed read.
