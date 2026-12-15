# GNAR-57 — Motion refinement and interaction recording

## Outcome

A restrained, shared motion system on the integrated build (`main` 5baf06e), with no animation
library or new dependency, plus one continuous real-time interaction recording. Motion is used
only for genuine state changes; input response, scrubbing and route changes stay instant, and
`prefers-reduced-motion` collapses everything to instant.

### What changed

- `frontend/src/style.css` — one motion section. Three roles drive from the generated duration
  tokens: press `--duration-micro` (120 ms), in-place selection `--duration-standard` (180 ms),
  event movement / highlight `--duration-emphasis` (240 ms). Only transform, opacity, colour and
  box-shadow are animated, never layout.
- Pressed feedback on every interactive control (`:active` → 0.5 px nudge + inset shadow).
- In-place selection easing for stage cards, mode chips, presets, tabs.
- Event movement (landing marker glide) and counter flash, gated to genuine playback advances
  (TICK/STEP/PLAY); scrubbing, reset, scenario change and pause are instant.
- Validation result counters flash colour-only on each fresh evaluation.
- Expandable `<details>` content fades in; native height change stays instant.
- One `:focus-visible` ring on every interactive element, both themes.
- Removed the former infinite event-pulse dot and unused connector sweep (continuous motion).
- `frontend/src/routes/Playground.tsx` — `genuineAdvance` ref distinguishes playback advances from
  SEEK/RESET/SELECT so only real transitions animate.
- `frontend/src/routes/ArchitectureChecker.tsx` — `reportRev` re-keys the result counters so a
  fresh Validate/starter flashes.
- `scripts/build_tokens.py` (bug fix) — inherit group-level `$type`, so the four `cubicBezier`
  easing tokens emit valid `cubic-bezier(...)` instead of literal arrays. Every existing
  `transition: … var(--easing-standard)` had been silently dropped before this fix.
- `frontend/scripts/playground-harness.mjs` — geometry is now sampled **during and after** every
  step transition and the Degrade toggle, plus a new motion block asserting pressed transform,
  selection duration, scrub frame-time, event animation, validation flash, and reduced-motion
  collapse.
- `frontend/scripts/capture-motion-recording.mjs` — committed CDP `Page.startScreencast` capture
  and Playwright-ffmpeg VP9/webm encode, at real time.

## PR

- Pull request: GeeteshSingh/Gnarchify#53 — `GNAR-57-motion` → `main`.
- Branch head SHA: `92057b1f860052fc1b54e8f30e15065226885aa1` (code `d68929d`, plus the docs report and a
  harness hardening that bounds CDP calls so a wedged renderer fails loudly instead of hanging).
- CI run id: `49536995842` (all checks pass on the branch head).

## Gate and verification results

Full release gate on the built bundle (`vite preview`):

| Harness | Result |
|---|---|
| capture identity (`landing-harness.mjs`) | PASS (27s) |
| playground scenarios and playback (`playground-harness.mjs`, extended) | PASS (58s) |
| checker rules (`architecture-harness.mjs`) | PASS (10s) |
| responsive overflow and desktop panes (`responsive-harness.mjs`) | PASS (27s) |
| workspace hierarchy (`workspace-hierarchy-harness.mjs`) | PASS (128s) |
| accessibility and contrast (`a11y-check.mjs`) | PASS (73s) |
| **gate** | **PASSED** |

CI (`49536995842`, head `92057b1`): Tests, build and audits PASS; RELEASE_GATE PASS; SPARK_PROFILE
PASS; PIPELINE_REPLAY PASS; GitGuardian PASS. (The first code-only head `d68929d`, run
`49533821063`, was also fully green with RELEASE_GATE 5m48s.)

- `npm test` → 160 passed, 0 failed.
- `tsc --noEmit` clean (part of `npm run build`).
- Build revision id present and correct: served `<meta name="livelens-build" content="5baf06e">`
  and the footer build line both name `5baf06e`, the HEAD built.
- The three reported production defects are covered by gate assertions that run: ARCH-007 wording
  identical in findings summary + expanded detail + passed verdict (`architecture-harness.mjs`);
  the stage-named reconciliation sentence `/records reached Clean =/` and the absence of a pending
  explanation when pending is 0 (`playground-harness.mjs`). No additions were needed — all three
  already run in the gate.

### Geometry deltas during transitions

The extended harness samples card boxes, connectors, controls, status line and the pipeline row
mid-flight (~16 ms into a 240 ms transition) and settled (~276 ms), across all four scenarios and
at 1440/390 in both themes, plus landing event movement and the Degrade Clean toggle both ways.
`MAX_DELTA = 0.5 px`; every sample held (the encoded transition animates paint, not geometry).
Recorded animation states in `playground-harness-transcript.json` → `motion`:

- pressed transform `matrix(1, 0, 0, 1, 0, 0.5)`, releases to `none`;
- selection `transition-duration` includes `0.18s`, properties `background-color, border-color,
  box-shadow, color, transform`;
- scrub input → visual response **18.6 ms**, handle `transition-duration: 0s`;
- event marker `animation-name: stage-event-in`; validation `flash-highlight`;
- reduced motion: stage/scrub `transition-duration: 0s`, event `animation-name: none`.

## Recording

- `evidence/gnar57-motion/session-1440-light.webm` — one continuous **35.8 s** session, 1440×900,
  light (the required deliverable).
- `evidence/gnar57-motion/session-390-light.webm` — one continuous 35.8 s session, 390×844, light.
- Sequence, uninterrupted: landing load with the hero playback running → navigation into the
  playground → play/pause/resume/restart/step/scrub → stage selection changes → the source-failure
  propagation (Collect red, dependants amber) → architecture preset chosen, Validate pressed,
  findings shown with a passing rule's outcome (ARCH-007) visible → back to the landing route.
- Encoder: Playwright's bundled `ffmpeg-1013` (VP9/webm) driven by the committed
  `frontend/scripts/capture-motion-recording.mjs`. Recorded at real time (frames / real elapsed
  time), not sped up or cut.

## Deliberately not animated

Page/route transitions; the stage card grid, connectors and playback controls (never moved); the
scrub handle following the pointer; any layout/geometry property. Decorative continuous motion
(the event-pulse dot, the unused connector sweep) was removed.

## Files left in the Captain drive

- `reports/GNAR-57.md` (this report).

## Cost

$0. Local + GitHub Actions minutes on the project runner; no paid services, no new dependency.
