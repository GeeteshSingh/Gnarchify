# LiveLens V2 — "Data in Motion": three creative directions

Status: creative revision, 2026-12-28. Concept pages, prototypes and documentation only — **no product code
changed and Phase 2 implementation stays halted** until the founder selects one direction. The engineering
preservation contract (`docs/V2_INVENTORY.md`, `docs/V2_PLAN.md` feasibility verdicts and ownership map) stands
unchanged. The rejected Optical Bench direction is recorded in `docs/V2_CREATIVE_DIRECTION.md`.

The founder's feedback drove this cycle: the seven Phase 1 concepts read as a lightly restyled V1. This cycle
replaces the visual premise instead of changing fonts, borders or card shapes. Working title **LiveLens — Data
in Motion**: spatial, fluid, approachable, technically credible; not an admin dashboard, not a white-card grid,
no decorative tilt, no gradients or glass, no overlays over content. Light and dark themes are designed
independently for every direction.

## 1. The three directions at a glance

| Direction | Two-line summary | Core metaphor | Best for | Main trade-off |
|---|---|---|---|---|
| **Tidal** (`renders/v2-directions/tidal/`) | Data as a watershed: one continuous current carrying records through five station markers, branching to quarantine when rejected. Rill is a pebble-lens companion with an iris, valve and flow tail. | Flow / water landscape | Approachability and editorial calm; non-technical visitors | Serif-led tone reads softer to some engineering buyers |
| **Prism** (`renders/v2-directions/prism/`) | A precision optical bench: a centred statement above a full-width five-stage rail in CSS perspective, with a readout column beside it. Prism is a faceted gimbal with a circular lens and brass tips. | Light / optical instrument | Technical credibility and fast five-second comprehension | Centred symmetry is more conventional; typography carries the identity |
| **Transit** (`renders/v2-directions/transit/`) | A service map: five stations on one line, a visible branch to quarantine, departure-board counters and a station-closure failure state. Gauge is a signal-head companion with lamp, needle and lens. | Wayfinding / operations board | Instant orientation on complex pipelines | Spatial map needs a careful keyboard order; warm map light theme needs tuned contrast |

Recommendation: **Prism**. Tidal is the strongest alternative when approachability matters most; Transit wins
if wayfinding speed outweighs the instrument tone. The recommendation and its reasoning are in §9.

Each direction is self-contained and delivers five pages:

- `landing.html` — desktop 1440×900 and mobile 390×844, both themes.
- `lens.html` — the companion character and all eight contract states, selectable, each bound to a real signal.
- `pipeline-lab.html` — interactive deterministic playback retaining all four scenarios, counters, reconciliation,
  provenance and controls.
- `architecture.html` — brief Architecture Studio treatment over the fixed Design contract.
- `index.html` — direction brief with tokens, type, motion storyboard, measured feasibility, regression ledger
  and four-perspective review.

The comparison gallery is `renders/v2-directions/index.html`, with thumbnails, side-by-side matrix and links to
every page. It is served locally for review (port noted in the Captain report) and copied to the Captain's drive
at `renders/v2-directions/`.

## 2. What is new versus Optical Bench

| Axis | Optical Bench (rejected) | Data in Motion (this cycle) |
|---|---|---|
| Base idea | One beam + five stations; the beam and brass reticle were added to a V1 card layout | Three distinct spatial systems: a watershed (Tidal), an instrument rail (Prism), an operations map (Transit) |
| Lens | A faceless aperture reticle | Three original companion characters — Rill, Prism, Gauge — with recognisable silhouettes, state-driven expressions and a strict no-invention contract |
| Layout | Shared two-column card layout across all seven screens | Different layout grammar per direction; landing journey is the dominant visual, not a supporting card |
| Themes | Daylight workbench / Darkroom blue-black | Independently designed per direction: Paper Tide / Deep Current; Daylight Lab / Blackout Lab; Signalboard Day / Night Service |
| Motion | Beam advance + aperture breathing | One deliberate state-change move per direction; no looping decoration; record movement only on real engine steps |
| Lab | Station cards with shared visual form | River station cards, instrument strip, and departure board; all show arrival, accepted path, quarantine branch and reconciliation |
| Verification | 28 shots | 64 shots (16 pages × 2 themes × 2 viewports) with axe 0 and zero horizontal overflow; screenshots visually inspected |

## 3. Landing

Requirements met in all three:

- The data journey is the dominant visual in the first viewport: five stages in the order `collect → store →
  clean → analyse → deliver`, with the current counts and state for a real deterministic step.
- Five-second read: plain-language headline names the data journey; stage names are visible without scrolling the
  concept; technical meaning appears on selection and inside disclosure controls.
- Thirty-second failure: one button switches to the recorded deterministic source-failure step (or, in Transit,
  "Close a station"). Collect is the single direct failure; four dependants turn amber; the counts and one
  recovery action are visible immediately. Tidal includes a four-cell impact strip (1 failure, 4 affected, 0
  dropped, 1 action).
- Simulation, recorded evidence and local runtime are clearly separated through three compact mode tabs in the
  hero. There is no wall of disclaimers; each mode has one sentence.
- No decorative tilted cards, no lines across text, no floating assistant panel over the hero, no gradient soup.
- The approved V1 logo mark (rounded square + waveform) is restored in every header. The optical reticle is not
  used as a logo.

Directional notes:

- **Tidal:** asymmetric editorial column beside a full-bleed watershed SVG. Stations sit on a flowing curve with
  depth from a tinted pool plane; mobile flattens the curve into a compact ordered list.
- **Prism:** centred statement, then a full-width calibrated rail with a CSS perspective rotation on the stage
  plane only (text stays unrotated; mobile and reduced motion flatten it). A top strip carries source, title and
  state.
- **Transit:** operations board: a bold condensed display headline, a station map drawn as one teal track SVG with
  a dashed quarantine branch, and three departure-board cards below.

## 4. Lens companion

All three companions follow the accepted `docs/V2_ASSISTANT.md` state machine (the eight states `idle`,
`explaining`, `validating`, `processing`, `waiting`, `warning`, `failure`, `recovery`), with deterministic copy
taken from the same structured fields. No LLM, no free text, no network call, no fabricated completion. Each
`lens.html` lets the reviewer switch state and shows the real signal that owns it. Personality is confined to
presentation — silhouette, eye/iris, lamp, needle and posture.

- **Rill (Tidal):** a river-pebble lens with a brass bezel, a top valve wheel, short pipe arms and a flow tail.
  Idle breathes; explaining shows a focus ray; warning raises amber brows; failure shows a cracked ring; recovery
  closes the ring green. No expressive geometry exists without a matching state.
- **Prism (Prism direction):** a faceted hexagonal turret with a gimbal antenna, two brass
  arms and a large optical lens. Validating closes brackets, processing pulses the brass tips, failure dashes the
  lens ring and angles the brows, waiting desaturates the iris.
- **Gauge (Transit):** a signal-head with two lamps, a top cap, wheels, a lens-iris and a gauge needle. Warning
  turns the lamp and iris amber and swings the needle; failure adds a crack and a red lamp; recovery returns the
  needle. The accessible name is in the visible state chip, never in the drawing alone.

The companion is always placed in normal page flow or a compact marker, never as a floating panel over content.
Dismissal/collapse and screen-reader rules remain those in `docs/V2_ASSISTANT.md`.

## 5. Pipeline Laboratory

The laboratory in all three directions is a real interactive prototype built from `buildScenario()` output
exported on 2026-12-28 into `renders/v2-directions/assets/data.js`. It retains:

- All four scenarios with the exact engine steps: `normal` (7), `quarantine` (6), `source-failure` (8),
  `backlog` (8).
- Controls: scenario switch, reset, previous/next step, deterministic play/pause at 0.5×/1×/2× (1600 ms ÷ speed,
  matching the existing tick), step-level updates only.
- Per-stage state word and cumulative count from the engine (`working`, `degraded`, `failed`, `unknown`,
  `inactive` mapped to the six-state operational vocabulary where applicable).
- Clean counter scope with the reconciliation identity `N reached Clean = accepted + quarantined + pending`, and
  the validated count. The identity reconciles at each step.
- Record chips from the step: `R` = recorded fixture, `S` = synthetic malformed row; rejected rows appear in the
  quarantine branch only when `reconciliation.quarantined > 0`, and accepted-record text only appears once the
  engine reports Clean processed records. **No record is animated or listed as accepted/quarantined before the
  engine step that owns it.** Playback advances whole steps; nothing interpolates between engine states.
- Notes (`what happened`, `why`, `affected`, `recovery`, `evidence`) and provenance string.

**How movement is shown per direction:**

- **Tidal:** flowing river dashes along a path through five stage cards. A step change recolours the stage edges
  and updates the counters; rejected rows appear in a dashed quarantine card beside the accepted list. On mobile
  the path is removed and stages stack.
- **Prism:** an instrument stage strip with a gauge rail line behind it and a reconciliation readout column. A
  failure turns one stage red and dependants amber; the rail light takes the failed colour rather than animating
  decorative particles.
- **Transit:** a departure board with stage cards, record chips and a quarantine branch ledger; `station-closed`
  states recolour the station card borders and the note panel. The map on the landing page uses the same engine
  state.

Every page displays the ethics boundary: the scenario source is labelled simulated where it is not recorded,
synthetic rows are marked `S`, and the provenance string is shown verbatim.

## 6. Architecture Studio treatment (brief, not full build)

Each direction sketches the chosen visual language over the frozen contract: a fixed five-node topology
(Source → Buffer → Processor → Event time → Store) whose nodes are views over existing `Design` fields; a
contextual inspector with the real fields; findings carrying rule id, ruleset version and used values; selecting
a node highlights the linked findings and changes the small companion's state. Only supported operations are
shown: edit existing fields, run the unchanged `evaluate()`, select findings. There is no arbitrary graph
execution and no invented estimate.

The ARCH-007 regression is fixed in all three treatments: a passed rule reads `ARCH-007 PASSED on ruleset v1:
…` (from the shared `formatRuleOutcome` pattern) and never shows the failure-shaped rule title.

- **Tidal:** a dotted-paper board with a flowing connector, nodes as river stones along the channel; the selected
  node feeds an inline Rill explanation.
- **Prism:** a technical instrument board on a dot grid with a horizontal bus line; the inspector and linked
  findings sit in a right readout column; the Prism companion sits inside the board.
- **Transit:** a transit-map line with five stop nodes and a timetable-style inspector; findings behave like
  service notices attached to a stop; Gauge sits in the corner of the board.

## 7. Typography, colour, spacing and components

All tokens are scoped per direction in each `style.css`; no external CDN, no paid asset. Fonts are either the
already-vendored Phase 1 woff2 pair (Space Grotesk, JetBrains Mono) or system faces for the concepts; the
production phase decides the exact self-hosted budget before shipping.

| Direction | Display | Interface / data | Light palette | Dark palette | Geometry |
|---|---|---|---|---|---|
| Tidal | Charter / Bitstream Charter / Georgia | DejaVu Sans; JetBrains Mono | Paper Tide: `#EEF4F0` canvas, `#FCFEFC` surface, `#0E1F1E` ink, `#0A6570` current, `#9A4B12` brass | Deep Current: `#06161A`, `#0D2428`, `#E8F4F1`, `#5FD8C5`, `#F0B467` | 3 / 10 / 18 / 28 px radii; 4–56 spacing; stations as river markers |
| Prism | Space Grotesk | JetBrains Mono | Daylight Lab: `#E8ECF4`, `#FFFFFF`, `#0B1220`, `#1D4ED8` signal, `#B3471C` brass | Blackout Lab: `#07090F`, `#0F131D`, `#F1F4FA`, `#9CBCFF`, `#FF8A5B` | 4 / 6 / 10 / 12 px radii; 4–40 spacing; squared instrument components |
| Transit | Liberation Sans Narrow / Nimbus Sans Narrow | Liberation Sans; JetBrains Mono | Signalboard Day: `#F7F0E1`, `#FFFBF2`, `#1A1612`, `#C43E14` signal, `#11695F` line | Night Service: `#12100E`, `#1C1815`, `#F5EEE3`, `#FF9D5C`, `#64D7C5` | 2 / 3 / 4 px radii; 4–44 spacing; signage blocks and linework |

Each direction defines its own semantic state palette (`ok`, `warn`, `bad`, `unknown`) and keeps the six
operational words. Contrast is checked by axe on every captured page in both themes.

### Motion storyboard

- **Tidal:** arrive (no loop) → focus (highlight eases 0–240 ms with `cubic-bezier(0.23, 1, 0.32, 1)`) → advance
  (river dash shifts one notch when the engine step advances) → settle (reduced motion collapses everything to
  instant; the state text and counts carry the meaning).
- **Prism:** calibrate (one rail sweep on load only) → press (0.985 scale, 120 ms transform-only) → shift (stage
  borders and rail colour change in 240 ms on step change) → still (no sweep under reduced motion).
- **Transit:** arrive (map from real step data; one line dash drift) → press (0.97–0.98 transform) → announce
  (counts and cards update together on a step) → hold (no drift or pulse under reduced motion).

No direction animates layout, uses parallax, animated gradients, confetti, typing effects or progress bars not
tied to real progress.

## 8. Performance feasibility and 3D measurements

Baseline from Phase 1 stands: V1 cold visit 152.71 kB gzip; local mobile Lighthouse 70/75/76; Three.js + R3F
lazy chunk 254 kB gzip is rejected. Every Data in Motion direction ships **no framework and no runtime 3D**
(0 kB added to the JS bundle for the procedural 2.5D layer); the visual system is DOM + SVG + CSS.

A hand-written companion spike was built and measured in Chromium 1255 on this device
(`renders/v2-directions/spike/`; raw output `measure-result.json`):

| Spike | Raw | gzip | First frame (in-page) | Fallback |
|---|---|---|---|---|
| Canvas 2D companion (`companion-canvas.js`) | 3,021 B | 1,197 B | 0.8–7.0 ms | SVG shown if `getContext('2d')` is null |
| Minimal WebGL companion (`companion-webgl.js`) | 2,363 B | 1,151 B | 0.2–1.7 ms with SwiftShader | SVG fallback rendered in 163 ms when Chrome is launched with `--disable-webgl --disable-webgl2` |
| Direction shipped companion | 0 B JS (inline SVG + CSS) | 0 B JS | part of first paint | Native; no-WebGL and reduced-motion work without JS |

Both spike scripts are loaded lazily by the spike page only and never enter a direction page or initial bundle.
`prefers-reduced-motion` is honoured by CSS in every page and by the spike script (it stops the animation loop).
The path to a true 3D companion, if the founder ever wants one, is therefore a ~1.2 kB lazy module behind a
feature check, not a 254 kB framework chunk. For mobile Lighthouse ≥ 90 performance / ≥ 95 accessibility and
CLS ≤ 0.02, the implementation route is: keep SVG/CSS, self-host at most the existing two woff2 files, preload
only on public routes, and run the existing gate harness.

## 9. Recommendation

**Choose Prism.** Reasons:

1. **Fastest five-second read with the strongest credibility.** The centred statement plus the full-width
   five-stage rail reads like a measured instrument, not a marketing landing. The five stage names, counts and
   states are visible in the first viewport and the failure simulation is one obvious button.
2. **Cleanest production path.** The whole identity is CSS perspective + SVG + native controls, with no new
   runtime, no 3D layer required, and a clear typography pair already vendored from Phase 1.
3. **Best extension to the other four surfaces.** Its component grammar (square instrument geometry, readout
   column, mono data, semantic state chips) maps cleanly to the workspace and Recorded Runs without reusing the
   rejected Optical Bench beam.
4. **Most distinct from V1.** It exchanges the V1 card grid for a calibrated rail and a companion character
   while keeping the honesty rules visible.

If the founder prioritises warmth and approachability over instrument precision, **Tidal** is the runner-up; if
the workflows are taught to operators and wayfinding matters more than lab precision, **Transit** is strongest.

## 10. Review evidence

### 10.1 Automated verification

Command: `node renders/v2-directions/capture.mjs` (Chromium 1255, axe-core from
`~/.capy/work/lighthouse/node_modules`, page server on port 8397). Result JSON:
`renders/v2-directions/capture-result.json`.

- 64 captures: 16 pages × 2 themes × 2 viewports (1440×900 and 390×844).
- Overflow: 0 positive overflows in all 64 (desktop reports -15 because of the scrollbar; measured as
  `scrollWidth - innerWidth`).
- axe (wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa, best-practice): 0 violations on all captured pages after
  fixing the findings listed in §10.3. The remaining contrast fixes were limited to the Transit light theme's
  current-tab and branch label.

The automated pass is not visual acceptance. Every direction's key screenshots were also inspected visually
(landing desktop/mobile, Lens pages, Pipeline Laboratory) and the observations were folded back into the
concepts: see §10.3.

### 10.2 Four-perspective review, per direction

**Tidal**

- *Non-technical stakeholder:* "Watch where your data flows and where it pools" is understandable in five
  seconds; the failure button shows 1 red station and 4 amber impacts immediately.
- *College student / beginner:* each stage leads with a plain verb job; technical names are inside disclosure
  controls; the river metaphor makes the sequence obvious.
- *Junior data engineer:* counts reconcile at every step; degraded means still serving from existing records;
  notes give one recovery action and the evidence path.
- *Senior / hiring manager:* the river is fed by the real deterministic engine, the rule engine and the accepted
  contracts; the honesty model is visible rather than decorative.

**Prism**

- *Non-technical stakeholder:* centred headline and a five-stage rail make the product legible at a glance;
  failure simulation is one click and the impact is visible beside the control.
- *College student / beginner:* technical names are behind disclosure rows; the stage detail explains the job
  before naming the tier.
- *Junior data engineer:* state words, counts and the reconciliation identity stay together; notes name the
  evidence and one recovery action.
- *Senior / hiring manager:* the instrument metaphor is restrained, every value is traceable, and architecture
  findings show rule id + ruleset version + used values.

**Transit**

- *Non-technical stakeholder:* the map shows source → stations → delivery and the quarantine branch instantly;
  closing a station shows the affected stops.
- *College student / beginner:* everyday verbs on five stops; technical terms sit in disclosure rows; the board
  never assumes Kafka knowledge.
- *Junior data engineer:* per-station counts, the reconciliation identity and engine notes are in one viewport;
  each failure step names one recovery action.
- *Senior / hiring manager:* the map is a strict rendering of the deterministic engine and unchanged
  architecture rules; state vocabulary and provenance are visible.

### 10.3 Regression fixes and screenshot self-critique

Founder-listed regressions fixed in the new concepts:

- **ARCH-007 failure-shaped title on a passed finding:** every architecture treatment renders
  `ARCH-007 PASSED on ruleset v1…` and never the failure-shaped rule title.
- **Workspace chart values contradicting the headline:** the direction briefs and gallery use only the values
  emitted by the real engine and show the reconciliation identity beside any counter; no illustrative series is
  used as a headline claim.
- **Assistant overlays obstructing content:** companions are placed in flow or a compact marker; nothing floats
  over the content being explained.
- **Ambiguous failure-state previews on Recorded Runs:** the recorded/not-live distinction is stated with concrete
  wording and a timestamp in the mode tabs; no ambiguous failure-shaped preview is used.
- **Inconsistent status terminology:** all pages keep to the six operational words (`healthy`, `degraded`,
  `stale`, `replaying`, `failed`, `unknown`) plus stage states; no invented variants.
- **Unapproved logo replacement:** restored the approved V1 mark (rounded square + waveform) in every header.
- **Excessive empty space and inconsistent component geometry:** each direction defines one geometry family and a
  compact spacing scale; the concepts were tightened after inspecting the first capture.

Screenshot review observations and resulting edits (Tidal/Prism/Transit were all inspected at desktop and mobile,
both themes; exact files are in the direction `shots/` folders):

- Pipeline Lab at step 1 showed quarantine and "accepted" text before Clean had processed the batch. Fixed in the
  shared engine: rejected rows and accepted text are gated by `reconciliation.quarantined > 0` and
  `reconciliation.processed`, so the UI never implies movement the engine has not recorded.
- Record chips were truncated visually without a full-text affordance; added a native `title` with the full
  summary and reason while keeping CSS truncation for layout.
- Tidal and Prism station buttons had aria-labels that duplicated visible content and failed axe's
  label-in-name mismatch; removed the redundant overrides and left the visible text as the accessible name.
- `scrollable` record lists and the gallery comparison table were made keyboard focusable (`tabindex="0"`).
- Transit's dark-theme current nav item and its light-theme branch heading both failed contrast; dark text was
  given to the current tab where needed and the branch heading uses primary ink.
- Pipeline stage labels were moved from tertiary ink to secondary ink so small 8–10 px data labels remain AA in
  both themes and all state tints.

### 10.4 Asset and risk notes

- All concept pages are self-contained under `renders/v2-directions/<slug>/`, with shared assets in
  `renders/v2-directions/assets/`; the gallery links into each.
- `assets/data.js` is generated from the real scenario engine via `buildScenario()` (2026-12-28). No engine logic
  was forked; only the concept data was serialized for static prototype use.
- No new dependency, no paid service, no API key, no production deploy, no backend change.
- Fonts: Tidal and Transit concept pages use installed system faces (Charter, DejaVu, Liberation Sans Narrow,
  Nimbus Sans Narrow); Prism uses the Phase 1 vendored Space Grotesk + JetBrains Mono. Production will need the
  final font hosting decision measured against the V1 budget.
- Lighthouse was not run on the concept pages themselves; the mobile budget is an implementation acceptance gate,
  and the measured companion spike plus the 0 kB framework approach is the feasibility evidence for it.
