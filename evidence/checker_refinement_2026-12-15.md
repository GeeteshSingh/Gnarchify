# Checker + workspace refinement pass (GNAR-45, 2026-12-15)

Host `opstree-Latitude-3410`, Vite 7.3.8 preview, headless Chrome 154 (CDP), Node 22.23.1,
React 19.2.0. Checker runs from the built bundle with no API; the Overview harness uses a
local mock of the read-only endpoints (`/sources`, `/ingest/state`, `/health`, `/metrics/windows`,
`/provenance`, `/health/snapshot`). No broker, no paid service, no new dependency, $0.

## What changed

- Checker configuration pane split into **Basic** (source type, workload, event rate, latency,
  engine, buffering) and **Advanced** (event size, retention, capacity, time semantics, late-event
  policy, identity, error handling, delivery, storage/serving, schema validation, deduplication,
  checkpointing, idempotency evidence). Advanced is collapsed by default and its open/closed state
  persists in `localStorage` under `livelens.checker.advanced`.
- Findings now show a compact per-severity summary row, then rows with a severity chip, rule id and
  the one-line finding; the full reasoning, values-used table, assumptions, reference and
  recommended correction are inside each row's expandable `<details>`. The engine's raw values are
  what the expansion renders (proved for ARCH-001: `streaming`, `python_consumer`, `no`).
- Mobile layout replaces the stacked scroll with a `role="tablist"` segmented control
  (Configure / Architecture / Findings), arrow/Home/End keyboard operable, one pane visible at a
  time, each pane keeps its own state.
- Overview (workspace home): the middle priority card now leads with a one-line **System condition**
  (status chip + what is happening and why), and on mobile the **Next action** card is ordered before
  the attention list and the per-source detail. Operational controls are unchanged.

## Commands run

- `npm test` — 145/145 pass.
- `npm run build` — `tsc --noEmit` + `vite build`, exit 0.
- `node evidence/checker_refinement_2026-12-15/checker-verify.mjs` — checker harness.
- `node evidence/checker_refinement_2026-12-15/overview-verify.mjs` — Overview harness.

## Results

- Checker: tabs hidden at 1440, all three panes visible; Advanced collapsed by default; Advanced
  open state survives reload; ArrowRight/ArrowLeft move tabs and focus; one pane visible at 390.
- Finding ARCH-001 expanded shows `Workload streaming`, `Processing engine python_consumer`,
  `Checkpointing no` and the recommended correction.
- axe 0 and painted contrast 0 in both themes at 1440 and 390 for the checker and the Overview;
  no horizontal overflow at 390.
- overview condition line present (`Healthy · 2 of 2 sources running…`); mobile action top 443 <
  attention 592 < sources 1391.

## Not verified

- The workspace hierarchy harness was not re-run against a real seeded API; the Overview harness
  used a mock of the documented endpoint shapes instead.
- Landing and Playground scenario-playback files are owned by another thread and were not touched.

## Captures

`checker-basic-{light,dark}-1440.png`, `checker-advanced-light-1440.png`,
`checker-findings-expanded-light-1440.png`, `checker-mobile-{config,architecture,findings}-light-390.png`,
`checker-mobile-findings-dark-390.png`, `home-overview-{light,dark}-{1440,390}.png`.
