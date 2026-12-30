# STATUS (resume from here)

Updated: 2026-12-16. Release: tag **`v1.0.0`**, commit **`976603b20b296d80af9fbe1b8baffba0ea8b8e56`**,
deployed to https://livelens.pages.dev. **Active development is paused pending real-user feedback.**
The measured release record is [`docs/PREVIEW_RELEASE_V1.md`](docs/PREVIEW_RELEASE_V1.md); this file
is the short resume point.

## Release v1.0.0

- **Tag** `v1.0.0` — annotated, points at `976603b` (verified on the remote with
  `git ls-remote --tags origin`: `refs/tags/v1.0.0^{}` → `976603b20b296d80af9fbe1b8baffba0ea8b8e56`).
  The prereleases `v1.0.0-rc` and `v1.0.0-rc.1` are unchanged.
- **Release SHA** `976603b20b296d80af9fbe1b8baffba0ea8b8e56` (merge of #61, GNAR-71 scalability QA).
- **Production deployment** (Cloudflare Pages project `livelens`)
  `27984620-c0da-4437-84bb-76f8005a23e2`, created 2026-12-16, serving `976603b`.
- **Rollback deployments still addressable:**
  - `79ec2cf1-dab7-4d40-9de8-26f4c684e4c6` serving `24ccf83` (`24ccf832e0cbb51474c2ddc71f31cf13fc2a4ae8`),
  - `0cd88108-ca91-4936-a988-a3f264075fb8` serving `e24851e` (`e24851eed3cf9994ec47b42d8620aadc18e784c4`).

## What is true now

- **Core pipeline** is released as part of `v1.0.0` (previously tag `v1.0.0-rc.1`, commit `6e44d3c`,
  CI run 47681112656) with one stated exception: **AC-V1-10 (anomaly false alarms) is not met**
  (0.83–1.05 per 1,000 held-out, upper 95% 1.30–1.57, target ≤1). 13 met, 0 partial, 1 not met.
- **Public experience** was added to `main` after that tag without a new release: landing page `/`,
  deterministic playground `#playground` (GNAR-35), architecture checker `#playground/architecture`
  (GNAR-36), Workspace home and read-only evidence screens (GNAR-37), and a full polish + subpath
  static-build pass (GNAR-38).
- **Workspace hierarchy.** Rail is Overview, Sources, Data Journey, Explore Data, Alerts, Recorded
  Runs with a collapsed, stateful Advanced group (Quarantine, Data quality, Consumer & recovery);
  the Overview answers now / needs attention / next action in the first 1440×900 viewport.
- **Playground counters.** The step reconciliation shows `received = accepted + quarantined + pending`
  with every term labelled; a record is quarantined only after Clean rejects it, and stored-but-
  unvalidated records are shown as pending (GNAR-46). Every counter now states its run scope and a
  second per-step `records = recorded + synthetic` identity is asserted (GNAR-52,
  `evidence/playground_scopes_gnar52_2026-12-15.md`).
- **Architecture checker honesty.** Passing rules state the rule id, ruleset version and measured
  facts; a bounded batch blocks volume/retention until a duration or total event count is supplied;
  every estimate carries its assumption labels; invalid numeric input is rejected inline and never
  clamped (GNAR-51, `evidence/gnar51_reproduction_2026-12-15.md`).
- **Outcome wording and counter scope.** One shared `formatRuleOutcome` renders every rule outcome
  (id + ruleset version + measured facts) the same way in the findings list, the per-rule detail
  and the verdict block; a passing rule no longer reads as its failure title. The playground
  identity names the Clean stage (`records reached Clean = accepted + quarantined + pending`) and
  drops the pending explanation when pending is zero (GNAR-55,
  `evidence/GNAR-55/reproduction_2026-12-15.md`).
- **Responsive and checker gear (GNAR-56).** The only horizontal overflow found on the live site (`/#playground` at 768–1363 px, both themes) came from the right-aligned mode tooltip anchored `left:0`; it now flips to `right:0`, and long unbroken copy wraps via scoped `overflow-wrap`. On desktop the checker configuration pane scrolls independently with a sticky **Validate** and stable neighbouring panes. `frontend/scripts/responsive-harness.mjs` runs the 64-case matrix in `gate-release.sh` (`evidence/gnar56_responsive_2026-12-15.md`).
- **Two experiences, two runtime needs.** Landing + playground + checker + `#replay` are a static,
  backend-free bundle. The workspace reads `/api/*` and needs `scripts/local_up.py`; on the public
  site it now opens a local-setup screen (GNAR-51) that names the real start commands, offers the
  recorded run, and keeps the probe's own error in diagnostics — never a failing dashboard and never
  invented numbers.
- **Release hygiene (GNAR-68).** Release SHA `bf26834` (implementation commit on branch `GNAR-68-release-hygiene`, PR #58). Production remains
  `https://livelens.pages.dev`, deployment `79ec2cf1-dab7-4d40-9de8-26f4c684e4c6` serving source
  `24ccf83`; this pass is not deployed until the Captain approves. Changes: the simulation tooltip
  now anchors left below 768 px (was ~53 px off the 390 px viewport) and right above it; search
  metadata (description, Open Graph, Twitter card, canonical, robots) and a repo-generated
  1200x630 OG card with favicon/manifest; a classic `/favicon.ico` (16+32 px ICO container) so the
  conventional probe is never a 404; route-specific document titles; mobile controls reach
  the documented 44 px target and `.action` measures the shared 36 px token. Lighthouse SEO
  0.82 → 1.00.

## Verification (measured in this repository)

| Check | Result |
|---|---|
| Backend | `PYTHONPATH=src python3 -m unittest discover -s tests` → **312 tests, OK (skipped=5)** |
| Frontend | `cd frontend && npm test` → **160 passed**; `npm run build` (`tsc` + `vite build`) clean |
| Design/a11y | `python3 scripts/design_check.py` → token parity + WCAG AA contrast PASS; axe 0 / painted contrast 0 across the 15 surfaces × light/dark × 1440/390 |
| Replay | `--runs 3` → one digest `d10db6c6…` from three independent projections |

Evidence index: [`docs/EVIDENCE.md`](docs/EVIDENCE.md). Notable files: `evidence/polish_2026-12-14.md`,
`evidence/gnar37_workspace_2026-12-14.md`, `evidence/playground_2026-12-14.md`,
`evidence/architecture_checker_2026-12-14.md`, `evidence/landing_ia_2026-12-14.md`,
`evidence/ux_review_2026-12-15.md`.

## Motion (GNAR-57)

A restrained shared motion layer (`frontend/src/style.css`) maps three roles to the generated
duration tokens — press 120 ms, in-place selection 180 ms, event movement / highlight 240 ms —
and animates only transform, opacity, colour and box-shadow, never layout. Scrubbing and route
changes stay instant; `prefers-reduced-motion` collapses every animation to instant. The extended
`playground-harness.mjs` samples stage-card geometry during and after every transition and asserts
the animation states; the full release gate passes. One continuous 35.8 s interaction recording and
its capture script live under `evidence/gnar57-motion/`.

## Motion, timeout and CLS corrections (GNAR-66)

The route entrance is keyed on full route identity (`routeIdentity` in `frontend/src/routes.ts`),
so `#playground/architecture` and the walk back both replay the same 180 ms content entrance as
every other route without remounting the header or the playground state. A replay request aborted
by the 10 s watchdog is classified `timeout` with its own honest wording and Retry, never as an
integrity failure. Loading panels (projection, Home's workspace state, replay) reserve a
`.loading-region` and the one-column `.layout` no longer stretches the rail, so measured CLS is
0.0000 at 390/768 on replay and workspace; the motion harness asserts all three. Evidence:
`evidence/motion-fixes/`.

## Frozen configuration

- Detector config hash **`b8fb072880a5cc1c`**. Anomaly estimator **v2**, hash **`1c6a8834334bf7e0`**.
- Any threshold or estimator change needs a new hash, a new dev-run log entry, a regenerated held-out
  suite and its own evidence file. No tuning without a new freeze.

## V2 Phase 1 (2026-12-28, not merged)

V2 contracts are in `docs/V2_*.md`: inventory and preservation, Optical Bench creative direction,
Lens assistant contract, 5-phase plan with file ownership, and the skill audit. The `v2` token
namespace was added to `design-system/tokens.json` (V1 tokens unchanged, no route restyled). Seven
concept surfaces render under `renders/v2-concepts/`. Feasibility: Three.js/R3F lazy chunk is
254 kB gzip versus a 139 kB gzip V1 bundle, so V2 ships procedural 2.5D. `v1.0.0` and the production
deployments are untouched.

## V2 Phase 2A — performance gate (GNAR-83, 2026-12-29)

- The single V1+2A bundle was split: non-landing routes and the V1 workspace shell
  (`frontend/src/workspace-app.tsx`) are lazy chunks, V1 `style.css` loads on demand for V1 routes.
  Initial JS is 293.5 kB raw / 89.4 kB gzip; the stage renderer is a 16 kB lazy chunk.
- Fonts subset (fontTools) to the 121 characters the Flume surfaces use; `index.html` carries the
  landing hero markup so the copy paints at HTML+CSS arrival (removed on mount, dropped on any
  non-landing hash).
- Lighthouse mobile on `/`: **98 / 100 / 98** (FCP/LCP 1.5–1.7 s, TBT 47–122 ms, CLS 0.0006),
  a11y/best-practices/SEO 100 each. Evidence: `evidence/v2_phase2a_perf_2026-12-29.md`.
- Fixed while verifying: `.fl-page button`/`.fl-page a` resets outranked `.fl-btn`, so the landing
  CTAs rendered as plain text; resets now use `:where()`.
- `npm test` 202/202, `phase2a-harness.mjs` 81/81, V1 route smoke clean.

## V2 Phase 2D — integration and release readiness (GNAR-83, 2026-12-29, in review on branch `GNAR-83-v2-phase2a`)

- One navigation: the Flume header carries Architecture, Lab, Onboarding and Workspace; V1 hashes
  `#home`, `#overview`, `#quarantine`, `#alerts` are rewritten to `#ws` views in `settleHash()`;
  `#sources`, `#pipeline`, `#quality`, `#consumers`, `#replay`, `#source`, `#explore`,
  `#playground`, `#playground/architecture` stay V1 and are linked from the workspace rail. `#sources`
  stays V1 because it carries the add / validate / preview flow and `#explore` the record detail.
- `docs/V2_PARITY_MATRIX.md` maps every V1 capability to its V2 location and names the gaps;
  `docs/V2_DEPLOY_READINESS.md` documents the deploy path and rollback anchors and is **not
  executed**; `docs/KNOWN_LIMITATIONS.md` §15–17 record the fold, the gaps and the harness
  disposition.
- `phase2d-harness.mjs` (self-contained) — 84/84 checks: route identity on both themes and three
  breakpoints, one h1, no overflow, axe 0, reduced motion, folded hashes, V1 screen resolution,
  offline API setup screen, static host recorded run with zero `/api` calls, no-WebGL fallback.
- Accessibility fixes found by the gate: the three workspace tables and the setup command block are
  keyboard-focusable (`scrollable-region-focusable`), 224/224 unit tests (two new route-fold tests),
  `tsc` clean.
- V1 release gate on this tree: `landing-harness`, `architecture-harness`, `responsive-harness`,
  `workspace-hierarchy-harness`, `a11y-check` — see `evidence/v2_phase2d_2026-12-29.md` for the
  exact verdict of each run. `playground-harness.mjs`, `motion-loading-harness.mjs`,
  `design-consistency-harness.mjs` and `workspace-harness.mjs` were retired: they asserted the V1
  landing hero demo and V1 shell that V2 replaced, with the V2 replacements named in
  `docs/KNOWN_LIMITATIONS.md` §17.
- No merge, no tag, no deploy: the founder decides after review.

## V2 Phase 2C — Engineering Workspace (GNAR-83, 2026-12-29, in review on branch `GNAR-83-v2-phase2a`)

- New Flume surface `#ws` (rail: Overview, Sources, Records & fields, Quarantine, Alerts;
  Investigate: Recorded runs, Pipeline laboratory, V1 playground) over the unchanged V1 runtime
  contracts: `loadProjection`, `loadSnapshot`, `loadWorkspaceState`, `loadDeadLetters`,
  `loadConsumerLag`, `loadTiers`/`loadPage`/`loadSchema`, `loadAnomalies`, `loadReplay`,
  `createSourcesApi`.
- Overview reads the real API: four cards with unit/window/source/scope, stage states mapped from
  the health snapshot, four separate charts (throughput, freshness gap, buffer occupancy,
  processing time — the last two honestly "not measured" when the runtime exposes no series),
  five-stage health table, quarantine & alerts summary, Lumen's four answers with navigation.
- Static host: local-setup screen with the failed probe message, no metric cards; the recorded
  run renders with zero `/api` calls.
- Tests: `npm test` 222/222, `phase2c-harness.mjs` 39/39 (static host + the real local API, both
  themes, three layouts, axe 0, painted contrast 0), V1 `run-workspace-harness.sh` pass,
  `phase2a-harness.mjs` 81/81, landing Lighthouse 99 / 99.
- Bundle: workspace is lazy (8.75 kB gzip JS + 1.88 kB gzip CSS); landing unchanged.
- Evidence: `evidence/v2_phase2c_2026-12-29.md`, `renders/v2-phase2c/`.

## V2 Phase 2B — interactive pipeline (GNAR-83, 2026-12-29, in review on branch `GNAR-83-v2-phase2a`)

- New Flume surface `#lab` (pipeline laboratory): `frontend/src/routes/Lab.tsx`,
  `frontend/src/lens/lab-model.ts`, `frontend/src/style-lab.css`, linked from the Flume header.
- Interactive pipeline driven by the unchanged deterministic engine: normal, backpressure,
  quarantine, source failure and recovery; step playback with a step rail, keyboard arrows and
  play/pause; stage inspection; record-level explanations with engine reasons and honest
  five-stage paths; reconciliation identity with pending note only when pending > 0; metric
  semantics (label, value, unit, window, source, scope) on every reading.
- Pebble and Lumen read the engine signals: processing, failure, warning, recovery, explaining,
  idle.
- Tests: `npm test` 218/218 (15 new lab-model tests + lab route test). Harnesses:
  `phase2b-harness.mjs` 86/86 (both themes × three layouts, axe 0, painted contrast 0, no
  overflow, 29-step reconciliation sweep, determinism, reduced motion, `?nogl=1`, touch targets);
  `phase2a-harness.mjs` still 81/81.
- Bundle: lab is a lazy route (5.24 kB gzip JS + 1.97 kB gzip CSS); the landing's Lighthouse
  mobile result is unchanged (98 / 100 / 98, `evidence/v2_phase2a_perf_2026-12-29.md`).
- Founder-review follow-up (same branch): mechanisms are selectable themselves (hit areas over
  the canvas + a five-button stage selector for mobile), the record path says `untracked` past
  Clean instead of inventing a trace, the timeline scrubs with a keyboard-operable slider, speed
  is 0.5x / 1x / 2x, stage count bars show accumulation and drain, Lumen answers what happened /
  why / what is affected / what to do next at every stage with contextual navigation to the
  record, the reconciliation or the recovered step, and a swipe on the mobile stage steps the run.
  Harness `phase2b-harness.mjs` is now 110/110 (adds every scenario in both renderers and context
  loss on the lab); `npm test` 222/222; `phase2a-harness.mjs` 81/81; landing Lighthouse 99.
- Performance gate closed: `evidence/v2_phase2_perf_before_after_2026-12-29.md` (before 61/44/56,
  LCP 5.6 s, TBT 410 ms, 762 KiB; after 100/94/99, LCP 1.7 s, TBT 80 ms, 420 KiB; JS heap
  2.1 -> 2.2 MB).
- Evidence: `evidence/v2_phase2b_2026-12-29.md`, `evidence/v2_phase2b_followup_2026-12-29.md`,
  `renders/v2-phase2b/`.

## V2 Phase 2A — Flume foundation (GNAR-83, 2026-12-29, in review on branch `GNAR-83-v2-phase2a`)

Branch `GNAR-83-v2-phase2a` from the frozen art-direction baseline `191b43c`; PR targets `v2`.
Milestone-level estimates from the 17–23 engineer-day total are tracked in [`TASKS.md`](TASKS.md)
(2A 4.5–6 · 2B 3–4 · 2C 6–8 · 2D 3.5–5).

- **Tokens and layout**: new `flume.*` production token namespace in `design-system/tokens.json`
  (Daylight / Nightwater palettes, self-hosted OFL faces, radii, motion) with `tokens.css` and the
  style tile regenerated; `build_tokens.py --check` and `design_check.py` pass.
- **Mechanism renderer** (`frontend/src/flume/**`): the frozen art-direction WebGL shader (glass
  shell transmission, Nightwater and Chalk daylight rigs) with a functional Canvas 2D fallback,
  automatic fallback on no WebGL, software GL, shader failure, context loss and slow first frame;
  the framebuffer state lives in React so scenario, selection and clock survive the switch.
  The mechanism shader is lazy-loaded (16 KB raw / 5.9 KB gzip).
- **Pebble** (`frontend/src/lens/**`): eight deterministic states shared by shader and 2D fallback,
  reachable only from real landing/onboarding signals (unit-tested), 40 px tile sheet
  (`?pebbleSheet=1`), docked bubble, aria-live.
- **Landing**: desktop, tablet and independent mobile pager compositions in both themes, headline
  “See the line before it breaks.”, simulated scenario selector driven by the existing deterministic
  engine (`buildScenario`), failure → recovery, stage selection, mobile pager with keyboard,
  touch swipe and stage tabs. Onboarding at `#onboarding` (Source → Validate → Review → Start)
  previews the three supported kinds, opens no connection and opens no `/api` request.
- **Verification**: `npm test` 202/202; `npm run build`; `frontend/scripts/phase2a-harness.mjs`
  81/81 checks (both themes × three layouts, axe 0, contrast 0, CLS 0, overflow 390/768/1363/1440,
  resize, navigation, reduced motion, `?nogl=1`, forced WebGL + real context loss, 40 px Pebble,
  onboarding); recording `renders/v2-phase2a/interaction.mp4`; evidence
  [`evidence/v2_phase2a_2026-12-29.md`](evidence/v2_phase2a_2026-12-29.md).
- **Measured gap**: Lighthouse mobile local shows accessibility/best-practices/SEO 100 and CLS 0,
  but performance 50 under local 4× throttling + SwiftShader (V1 baseline 70–76 on the same host)
  because the V1 app shell still ships in one initial chunk; carried to Phase 2D.

## Open items

Active development is paused pending real-user feedback. Outstanding work is recorded as V2 items in
[`docs/BACKLOG.md`](docs/BACKLOG.md). No tuning or feature work is planned for the V1 line.

## Known limitations

The single consolidated list is [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md). In brief:
- **Anomaly evaluation is deliberately unscored on the default path**: the held-out suite is frozen
  and no further windows are scored or plotted without a new freeze.
- **AC-V1-10 is NOT MET and stays that way**: 0.83–1.05 false alarms per 1,000 held-out records
  (upper 95% 1.30–1.57) against a target of ≤1; detector config hash `b8fb072880a5cc1c` is frozen
  and was not tuned.
- **The Engineering Workspace is local-only by design**: the public host serves only the static
  bundle and the three approved replay JSON artifacts; `/api/*` screens open the local-setup panel
  on the public site and never expose the control plane, runtime DBs or credentials.
- **Pipeline consumer is the throughput bottleneck**: ~38–39 events/s, limited by **three
  `synchronous=FULL` SQLite commits per event** (event, heartbeat, progress) at ~7.1 ms each — ~92% of
  the measured 26.15 ms/event. The synchronous offset commit is ~5% and schema validation ~1.3%;
  neither is the cause (`reports/GNAR-74.md`).
- **The API is capped by its own `RequestBudget`**: 120 burst / 2 req/s / 8 in flight per process, a
  design limit, not hardware.
- **`/health/snapshot` builds three `AdminClient`s per request** at ~55 ms each (170 ms median, 6.0 s
  with the broker dead), which is the read p95 tail; projection reads can additionally block behind
  the consumer's rollback-journal commits (measured p95 1002 ms, gone under WAL).
- **Workspace focus edge**: entering the workspace drops keyboard focus to `body` after the topbar
  swap; visual focus order is otherwise intact.
- **The secret scan runs `--log-opts=--all`**, so a commit on any pushed branch reddens every PR and
  `main`; it should be scoped to the ref under test.
- Also unchanged: 4 GiB is a cgroup cap on an 8 vCPU / 15.4 GiB host; detector calibration not
  demonstrated; real-feed numbers are conformance, not accuracy; CSV has a trust boundary but no
  egress isolation; lag not measurable by default; dead-letter/quality screens are evidence-backed;
  registry not started by default; no screen-reader pass; automated scans are not WCAG conformance;
  single-node, single-consumer; Spark opt-in with measured limits; playground is a simulation;
  checker is conceptual.

## 2026-12-30 — V2 release remediation (branch `GNAR-83-v2-remediation`)

- The lab renders from one snapshot and derives each record's current state from the step's
  counters: no record reads accepted before validation reaches it; Lumen is cause / impact /
  evidence / next action; playback stops at the final frame and offers Replay.
- The architecture checker separates bounded batches from continuous streams (per-execution
  volume, schedule required before daily or retained volume, assumptions stated).
- The workspace names four runtime conditions plus simulated and recorded; recorded runs never
  inherit a runtime failure banner.
- `#architecture` renders inside the shared Flume shell; Walk the pipeline is the primary public
  CTA; onboarding previews a start with validated / accepted / rejected / previewed counts.
- Evidence: `evidence/v2_remediation_2026-12-30.md`.
