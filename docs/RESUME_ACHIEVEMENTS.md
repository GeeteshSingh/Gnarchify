# Résumé / portfolio achievements — LiveLens V1 Preview

Each line is one verifiable result with its evidence. Every number is measured; nothing is rounded
up and no percentage appears that is not in the cited file. Release head `6e44d3c`, tag
`v1.0.0-rc.1`, CI run [47681112656](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47681112656).

- **Built and shipped a real-time data-engineering platform end to end** — three source types
  (Wikimedia SSE, USGS GeoJSON poll, validated CSV) → Kafka KRaft → idempotent SQLite Silver/Gold →
  read-only FastAPI → React/Vite dashboard — with 13 of 14 V1 acceptance criteria met and the one
  miss documented with its numbers rather than hidden. (evidence: `docs/ACCEPTANCE_CRITERIA.md`,
  `docs/PREVIEW_RELEASE_V1.md`)

- **Kept a large test suite green in CI**: **235 Python tests** (`OK`, 5 broker tests skipped by
  design) plus **41 frontend tests**, a `tsc` + `vite build`, and both dependency audits — all passing
  in run [47681112656](https://github.com/GeeteshSingh/Gnarchify/actions/runs/47681112656), and the
  same suite re-passing with an empty `HOME` (hermetic). (evidence:
  `evidence/ci_github_run_release_2026-12-06.log`, `evidence/ci_hermeticity_2026-12-06.log`)

- **Wired a secret scan into the pipeline**: gitleaks 8.30.1 over the **full commit history and the
  working tree: 0 findings**, with an allowlist that refuses to run unless every exemption carries a
  written reason, and a planted key + PAT caught in a throwaway clone. (evidence:
  `evidence/secret_scan_2026-12-06.log`)

- **Proved the stack fits a hard memory budget**: one command brought up broker + consumer + API +
  dashboard from a fresh clone inside a `systemd` `MemoryMax=4G` cgroup (swap off), peaking at
  **654 MiB of 4096** and answering `/health` in 19 s and the dashboard 5 s later. (evidence:
  `evidence/4gb_start_2026-12-06_b.log`)

- **Cut dashboard startup to one command with measured timing**: `/health/snapshot` answered at
  **29 s** and the dashboard at **33 s** from a fresh clone. (evidence:
  `evidence/one_command_dashboard_check_2026-12-06_b.log`)

- **Built an anomaly estimator that catches every large spike** — **100% recall at +5σ** with **0
  windows of delay** at every tested mean — and **improved the false-alarm rate roughly 10×** from
  the original 20-window MAD, but it is **still above target**: 0.83 / 1.05 / 0.97 false alarms per
  1,000 windows (upper 95% 1.30 / 1.57 / 1.46) against a ≤1 target, versus 11.3–11.8 per 1,000 for
  the legacy estimator. The miss is recorded as AC-V1-10 not met, with no post-freeze tuning.
  (evidence: `evidence/anomaly_evaluation_heldout_2026-12-06.md`, `docs/ANOMALY_ESTIMATOR.md`)

- **Validated a frozen classifier against real captures as conformance**: **9/9** labelled windows
  agree (3 STREAMING / 3 MICRO_BATCH / 3 BATCH) on recorded Wikimedia and USGS feeds, with labels
  committed before scoring. (evidence: `evidence/real_feed_classification_2026-12-06.md`)

- **Demonstrated replay determinism**: three independent projections produced one digest
  `d10db6c6…`. (evidence: `evidence/replay_determinism_2026-12-06.log`)

- **Held an end-to-end label-flip invariant** over 10,000 real SSE events through a real broker with
  21 forced label changes: sent = consumed = inserted = distinct `event_id` = 10,000, **0
  duplicates**, 1 connection, 0 revokes. (evidence:
  `evidence/label_flip_invariants_10k_2026-12-06.log`)

- **Shipped an auditable override path**: actor/reason enforced, the computed label preserved under
  an override, append-only triggers, `chain_valid: true`, and a tampered store refused with `503`.
  (evidence: `evidence/classification_overrides_2026-12-06.log`,
  `evidence/override_integrity_2026-12-06.log`)

- **Held a documented accessibility baseline**: 16 populated axe cases with **0 violations** and
  painted-surface contrast of **5.29:1 light / 6.41:1 dark** (WCAG AA is 4.5:1), across two viewport
  sizes and both appearances — explicitly not a WCAG conformance claim. (evidence:
  `evidence/gnar19_a11y_2026-12-06.json`)
