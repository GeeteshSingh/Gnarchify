# LiveLens V1 Preview release

**Preview release, with one explicit exception.** This note records a V1 **preview** released on the
founder's authority even though the acceptance gate is not fully green. Thirteen of fourteen
acceptance criteria are met; **AC-V1-10, the anomaly false-alarm target, is not met** and is shipped
as a stated, measured miss rather than rounded away.

| Field | Value |
|---|---|
| Release commit | [`6e44d3c`](https://github.com/GeeteshSingh/Gnarchify/commit/6e44d3c336ba419ed9245df94650f473f891524e) |
| Tag | `v1.0.0-rc.1` |
| CI run at this commit | [47681112656](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47681112656) — both jobs green |
| Python tests | 235 run, `OK (skipped=5)`; the 5 skipped are broker-guarded `tests/test_pipeline.py` tests |
| Frontend tests | 41 pass; `tsc` + `vite build` clean; `npm audit` 0 |
| Secret scan | gitleaks 8.30.1 over full history and working tree: 0 findings, one described allowlist entry |
| Earlier release candidate (history) | [`ab36a3a`](https://github.com/GeeteshSingh/Gnarchify/commit/ab36a3a6373875ff7fdb4fa422028d0b0b81c30d) / [run 47645105585](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47645105585), both jobs green |

The earlier candidate at `ab36a3a` is kept as history. It carried the same gate state (13 met, 1 not
met); `6e44d3c` adds the finishing visual corrections and is the commit this preview ships.

## What V1 is

LiveLens is a small real-time data-engineering and observability platform for public event feeds. It
ingests Wikimedia RecentChanges over SSE, the USGS `all_hour` GeoJSON summary by gated poll, and a
local CSV file; admits every record through a frozen contract; retains the raw envelope in a
single-node Kafka KRaft broker; and projects an idempotent SQLite Silver/Gold store that a read-only
FastAPI service and a four-screen React dashboard query. Every number in this project is backed by a
stored command output under `evidence/`; nothing on the default path costs money, needs an API key,
calls an LLM, or sends telemetry.

## The exception: AC-V1-10 (anomaly false-alarm rate)

The acceptance criterion targets **at most 1 false alarm per 1,000 scored windows** on held-out
synthetic data. The frozen estimator **does not meet it on the upper confidence bound.**

Measured on the frozen estimator **v2** (shipped), held-out seeds from `20261206`, unseen means
25 / 250 / 2500 events/window:

| Mean | False alarms / 1,000 | Upper 95% CI | +5σ recall | Precision | Delay |
|---|---|---|---|---|---|
| 25 | 0.83 | 1.30 | 100% | 0.87 | 0 windows |
| 250 | 1.05 | 1.57 | 100% | 0.91 | 0 windows |
| 2500 | 0.97 | 1.46 | 100% | 0.89 | 0 windows |

Warm-up: the first **60 windows** after a start or restart are `insufficient_baseline` and never
scored. Detection at +5σ is **100%** with **0 delay** at every mean.

For comparison, the **original 20-window MAD** on the same held-out windows measured **11.3–11.8
false alarms per 1,000** at **91.5–97%** +5σ recall. The shipped estimator is roughly a tenfold
improvement, but it still sits above the target.

**Decision and freeze.** The shipped estimator stays **v2**, configuration hash **`1c6a8834334bf7e0`**
(3-sigma-clipped standard deviation, 120-window maximum baseline, 60-window minimum, c4 small-sample
correction, threshold 3.5 two-sided, unchanged). A pre-registered third estimator (v3,
`a098c344b3000014`, 240-window maximum) measured 0.70 / 0.88 / 0.70 per 1,000 with upper bounds
1.14 / 1.36 / 1.14 and was **rejected** by the same upper-bound rule. **No third tuning attempt is
planned.** Any future change requires a new hash, a new freeze entry and its own held-out run; the
held-out result is never used to tune the configuration. Evidence:
`evidence/anomaly_evaluation_heldout_2026-12-06.md`, `evidence/anomaly_evaluation_heldout_v3_2026-12-06.md`,
`docs/ANOMALY_ESTIMATOR.md`, `docs/ACCEPTANCE_CRITERIA.md`.

## Known limitations (the full list)

- **Anomaly target not met.** AC-V1-10 misses its ≤1 per 1,000 upper-bound target for the reasons
  above. The estimator is an uncalibrated operating point, not a probability; the rolling score has
  no persistence and no hysteresis, so a flag is a question, not an alarm.
- **The 4 GiB figure is a cgroup cap, not a 4 GB machine.** The measured run puts the host processes
  in a `systemd` scope with `MemoryMax=4G`, swap disabled, broker capped at 1024 MiB. It peaks at
  **654 MiB** on an 8 vCPU / 15.4 GiB host. It shows the stack fits in 4 GiB; it does not show a run
  on a physical 4 GB box.
- **Detector and calibration scope.** Every accuracy figure is synthetic and true by construction.
  Calibration is stated as "not demonstrated" because the held-out suite has zero strict errors.
  Confidence is an uncalibrated heuristic score. The detector has named bad regions (period jitter
  ≥0.6, two-event batches, spread/period 0.25, rate ratios ≥64, sparse rates ≤0.1 events/s, the 900 s
  boundary) where `UNKNOWN` is the correct answer.
- **Real-feed results are conformance, not accuracy.** The nine labelled windows (3 STREAMING, 3
  MICRO_BATCH, 3 BATCH) come from captures labelled by a written rule that shares the detector's
  cut-offs; the frozen detector agrees 9/9. That is agreement on one day's bounded windows, not
  independent ground truth.
- **CSV is a documented trust boundary with no egress isolation.** A file is validated whole under
  caps (1 MiB, 1,000 rows, 64 columns, 4,096-character fields), written to a digest-named `0600`
  spool with `O_EXCL` under a crash-released lock, and published only with `--confirm-publish`. An
  internal Docker network was able to reach a host-gateway listener, so publish only to a broker the
  operator controls.
- **No screen-reader pass.** axe reports zero violations across the audited screens, states and both
  appearances, and a painted-surface contrast probe measures real text colours — but there is no
  screen-reader transcript and no whole-state audit with assistive technology.
- **Automated a11y scans are not WCAG conformance.** Zero axe violations is a scan result, not a
  WCAG 2.2 AA conformance claim, and there is no independent accessibility review.
- **Single-node, single-consumer design.** Kafka runs at replication factor 1; the SQLite projection
  accepts one consumer; there is no failover. State is capped at 100,000 events and never expires.
- **Fixed broker endpoint is operator configuration.** Broker endpoints are never derived from input
  or from uploaded files; they are set by the operator and must be loopback/local under the control
  of the run. A run will not discover or negotiate an endpoint.
- **Delivery and replay are narrower than they look.** No end-to-end at-least-once, effectively-once
  or lossless claim exists; the only measured delivery behaviour is offset commit/re-delivery around
  the broker. Replay determinism is proven on a synthetic input. Pre-Bronze quarantine keeps a reason
  code and digest, never payload bytes.

## What this preview does not claim

- It is not production telemetry, not a hosted service, and not a capacity plan.
- It is not an accuracy claim on real feeds and not a calibrated confidence.
- It is not exactly-once, effectively-once or lossless.
- It is not WCAG 2.2 AA conformance and not an independent security assessment.
- The one criterion it misses is stated with its numbers rather than rounded away.

The per-criterion status lives in `docs/ACCEPTANCE_CRITERIA.md`; the broader release-candidate record
it supersedes stays at `docs/RELEASE_CANDIDATE_V1.md`; live state is in `STATUS.md`.
