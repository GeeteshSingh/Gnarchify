# STATUS (resume from here)

Updated: 2026-12-16. Branch: `GNAR-68-release-hygiene` (PR into `main`), release SHA listed under
"Release hygiene" below. Version: **V1 Preview** + the public product
surface. The measured release record is [`docs/PREVIEW_RELEASE_V1.md`](docs/PREVIEW_RELEASE_V1.md);
this file is the short resume point.

## What is true now

- **Core pipeline** is released at tag `v1.0.0-rc.1` (commit `6e44d3c`, CI run 47681112656) with one
  stated exception: **AC-V1-10 (anomaly false alarms) is not met** (0.83–1.05 per 1,000 held-out,
  upper 95% 1.30–1.57, target ≤1). 13 met, 0 partial, 1 not met.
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

## Open items

1. **AC-V1-10** — accept the measured miss or revise the target, with a new freeze if the estimator
   changes. No further tuning is planned.
2. **Release of the public surface** — landing/playground/checker/workspace shipped after `v1.0.0-rc.1`
   without a new tag; cut a tag when the public experience is the release of record.
3. **Not measurable on the default path** — per-source consumer lag and recovery read a configured
   evidence file and render "not measured" without it; a live lag query would be a new backend
   endpoint, not a frontend change.

## Known limitations

The single consolidated list is [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md). In brief:
- **Anomaly evaluation is deliberately unscored on the default path**: the held-out suite is frozen
  and no further windows are scored or plotted without a new freeze.
- **AC-V1-10 is NOT MET and stays that way**: 0.83–1.05 false alarms per 1,000 held-out records
  (upper 95% 1.30–1.57) against a target of ≤1; detector config hash `b8fb072880a5cc1c` is frozen
  and was not tuned in this pass.
- **The Engineering Workspace is local-only by design**: the public host serves only the static
  bundle and the three approved replay JSON artifacts; `/api/*` screens open the local-setup panel
  on the public site and never expose the control plane, runtime DBs or credentials.
- Remaining known edge: entering the workspace still drops keyboard focus to `body` after the
  topbar swap; visual focus order is otherwise intact.
- Also unchanged: 4 GiB is a cgroup cap on an 8 vCPU / 15.4 GiB host; detector calibration not
  demonstrated; real-feed numbers are conformance, not accuracy; CSV has a trust boundary but no
  egress isolation; lag not measurable by default; dead-letter/quality screens are evidence-backed;
  registry not started by default; no screen-reader pass; automated scans are not WCAG conformance;
  single-node, single-consumer; Spark opt-in with measured limits; playground is a simulation;
  checker is conceptual.
