# TASKS — LiveLens V2 Phase 2 (Flume)

Baseline: art direction **frozen at PR #67 commit `191b43c`** (`GNAR-82-v2-slice`). All Phase 2
work lands on `v2` through reviewable PRs; V1 production and `main` stay untouched until the
founder approves the final integration.

## Milestone estimates (from the 17–23 engineer-day total)

| Milestone | Scope | Estimate (engineer-days) | Status |
| --- | --- | --- | --- |
| **2A — Foundation and landing** | production Flume tokens + responsive layout system; Landing desktop/tablet/mobile in both themes; five refined mechanisms (WebGL + Canvas 2D fallback); Pebble eight states, docked/expanded, 40 px legibility; renderer abstraction, fallback and state continuity; navigation, loading, transitions, reduced motion; onboarding route; tests + harness | **4.5 – 6** | in review (GNAR-83) |
| **2B — Interactive pipeline** | normal / backpressure / quarantine / source failure / recovery scenarios; stage inspection; record-level explanations; deterministic reconciliation and metric semantics | 3 – 4 | done (in review) |
| **2C — Engineering workspace** | integrate V1 runtime capabilities: source management, pipeline health, Data Explorer, Bronze/Silver/Gold, quarantine + alerts, historical replay, buffer occupancy, throughput, freshness, latency; contextual Lumen explanations | 6 – 8 | done (in review) |
| **2D — Integration and release readiness** | end-to-end verification, V1 ↔ V2 feature parity matrix, visual regression, responsive + accessibility verification, performance profiling, failure and recovery testing, deployment and rollback readiness | 3.5 – 5 | done (in review) |
| **Total** | | **17 – 23** | |

## Phase 2A — GNAR-83

- [x] Worktree from frozen baseline `191b43c` on branch `GNAR-83-v2-phase2a`
- [x] Production design tokens: `flume.*` namespace in `design-system/tokens.json`, regenerated `tokens.css` + style tile (`build_tokens.py --check`, `design_check.py` pass)
- [x] Responsive layout system: desktop / tablet / mobile breakpoints, one composition per layout, no horizontal overflow at 390 / 768 / 1440 in both themes
- [x] Renderer abstraction: WebGL shader, Canvas 2D fallback, software-GL detection, `?nogl=1`, `webglcontextlost` handling; state lives in React so scenario, selection and clock survive a fallback
- [x] Five refined mechanisms: frozen art-direction shader (`mech-shader.ts`) + Canvas 2D painter (`mechanisms2d.ts`), shared camera projection ties DOM labels to the mechanism positions
- [x] Pebble: eight deterministic states (`pebble-state.ts`), shader + Canvas 2D fallback, 40 px legibility, docked/expanded bubble, live region
- [x] Landing in both themes (Daylight / Nightwater), simulated scenario selector with real deterministic engine values, failure → recovery
- [x] Onboarding route (`#onboarding`): Source → Validate → Review → Start, real admission caps, opens no connection
- [x] Navigation, loading state, route entrance, reduced motion
- [x] Unit tests: `flume-state.test.mjs`, `onboarding.test.mjs`, `routes.test.mjs` (onboarding route)
- [x] Browser harness: `frontend/scripts/phase2a-harness.mjs` (both themes × three layouts, axe, overflow, fallback, context loss, reduced motion, mobile pager keyboard/touch, Pebble 40 px, onboarding)
- [x] Interaction recording: `renders/v2-phase2a/interaction.mp4`
- [ ] Phase 2A review by Captain / founder

## Engineering notes

- Software WebGL (SwiftShader/llvmpipe) is detected before the first full-size frame; the renderer goes straight to Canvas 2D and reports `data-backend-reason="software-rendering"`. Forced WebGL (`?flumeForceGl=1`) is kept for evidence, and a slow first frame (> 900 ms) falls back automatically (`slow-fallback`).
- Phase 2A does not touch V1 route code except the router table (new `onboarding` screen), the landing route (replaced), and `main.tsx` mounting. V1 landing harness (`landing-harness.mjs`) asserts the old landing DOM and is superseded; it is migrated in Phase 2D.

## Phase 2B — GNAR-83 (pipeline laboratory)

- [x] `#lab` route in the Flume identity (`routes/Lab.tsx`, `lens/lab-model.ts`, `style-lab.css`), linked from the Flume header
- [x] Five conditions from the deterministic engine: normal, backpressure, quarantine, source failure, recovery
- [x] Step playback (back / play-pause / step / reset, step rail, arrow keys, 1.8 s cadence)
- [x] Stage inspection: state, purpose, metric, dependency, evidence summary and path, step notes
- [x] Record-level explanations: label, outcome, fields, engine reason, five-stage path with honest aggregate verdicts
- [x] Deterministic reconciliation: received = accepted + quarantined + pending, pending note only when pending > 0, unit and window
- [x] Metric semantics: label, value, unit, window, source, scope on every reading
- [x] Pebble / Lumen readings driven by the same engine signals
- [x] Unit tests `lab-state.test.mjs` (15) + lab route test (`npm test` 218/218)
- [x] Browser harness `phase2b-harness.mjs` 86/86; Phase 2A harness still 81/81
- [x] Recording `renders/v2-phase2b/interaction.mp4`, screenshots, `renders/v2-phase2b/results.json`
- [x] Founder-review follow-up: mechanism hit areas, stage selector row, honest `untracked` record path, timeline scrubbing + 0.5x/1x/2x speed, count bars, Lumen's four answers with contextual navigation, mobile swipe, renderer-failure continuity
- [x] Both-renderer verification for every scenario (Canvas 2D and forced WebGL), harness 110/110, tests 222/222
- [x] Performance gate closed with a before/after table (score, LCP, TBT, CLS, bytes, memory)
- [ ] Phase 2B review by Captain / founder

## Phase 2C — GNAR-83 (engineering workspace)

- [x] `#ws` route in the Flume identity (`routes/Workspace.tsx`, `lens/ws-model.ts`, `style-ws.css`) over the unchanged V1 API contracts
- [x] Overview: four readings with unit/window/source/scope, five-mechanism stage from the health snapshot, Lumen's four answers with navigation
- [x] Separate charts: throughput, freshness gap, buffer occupancy (only with lag evidence), processing time (not measured) — each with source, scope, unit, window and a data table
- [x] Pipeline health by stage from `GET /api/health/snapshot`, quarantine & alerts summary
- [x] Sources (lifecycle controls), Records & fields (Bronze/Silver/Gold), Quarantine, Alerts, Recorded runs (zero `/api` calls)
- [x] Static-host honesty: local-setup screen with the failed probe's own message; no invented numbers
- [x] Browser harness `phase2c-harness.mjs` 39/39 (static host + real local API, both themes, three layouts, axe 0, painted contrast 0)
- [x] V1 harnesses stay green: `npm test` 222/222, `run-workspace-harness.sh` pass
- [x] Recording `renders/v2-phase2c/interaction.mp4`, 15 screenshots
- [ ] Phase 2C review by Captain / founder

## Phase 2D — GNAR-83 (integration and release readiness)

- [x] One V1→V2 hash fold (`home`, `overview`, `quarantine`, `alerts` → `#ws` views) via `history.replaceState` in `settleHash()`; `#sources`, `#explore`, `#pipeline`, `#quality`, `#consumers`, `#replay`, `#source`, `#playground`, `#playground/architecture` stay V1
- [x] Flume header nav: Architecture, Lab, Onboarding, Workspace (the V1 `Playground` link removed); workspace rail links the V1 screens that remain
- [x] `docs/V2_PARITY_MATRIX.md` — every V1 capability mapped to its V2 location and the named gaps
- [x] `docs/V2_DEPLOY_READINESS.md` — deploy path, exit criteria and rollback anchors, documented and **not executed**
- [x] `docs/KNOWN_LIMITATIONS.md` sections 15–17 — folded hashes, V2 gaps, harness disposition
- [x] Browser harness `phase2d-harness.mjs` — every route, both themes, three breakpoints, keyboard, axe, reduced motion, V1 screen resolution, offline API, static host, no-WebGL fallback
- [x] V1 harnesses migrated to the V1 screens that remain; `playground-harness.mjs`, `motion-loading-harness.mjs`, `design-consistency-harness.mjs` and `workspace-harness.mjs` retired with named V2 replacements
- [x] Workspace tables and the setup command block made keyboard-focusable (`scrollable-region-focusable`)
- [x] Artboard comparison shots, end-to-end recording, bundle/heap before-after, Lighthouse per public route — `evidence/v2_phase2d_2026-12-29.md`
- [ ] Phase 2D review and merge by Captain / founder (no merge, no deploy from this branch)
