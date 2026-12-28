# GNAR-77 — V2 Phase 1: repository audit, feasibility, creative direction and design-system contract

## Outcome

Phase 1 ships **docs + V2 token namespace + seven rendered design concepts and their screenshots**.
No route was restyled, no product behaviour changed, nothing was deployed, `v1.0.0` and the rollback
deployments are untouched, $0 spent. One PR on branch `GNAR-77-v2-phase1` (not merged).

Deliverables in the repo:
- `docs/V2_INVENTORY.md` — every route, engine, API contract and release-gate harness, with what V2
  may restyle and what it may not change.
- `docs/V2_CREATIVE_DIRECTION.md` — the binding "Optical Bench" identity.
- `docs/V2_ASSISTANT.md` — the Lens state machine, copy contract, accessibility and zero-cost operation.
- `docs/V2_PLAN.md` — feasibility numbers, phases, acceptance gates, file-ownership map, end artefacts, risks.
- `docs/V2_SKILLS.md` — skill audit, workstream mapping and the visual-acceptance rule.
- `design-system/tokens.json` + generated `tokens.css` — new `v2` namespace; `design-system/MASTER.md` §17
  documents the component contract.
- `renders/v2-concepts/` — seven concept pages, `capture.mjs`, and 28 screenshots.
- `evidence/v2_phase1_*` and `docs/EVIDENCE.md` index entries.

## Feasibility (measured on this device, 2026-12-28)

- **V1 baseline:** single JS chunk **475.19 kB raw / 138.98 kB gzip**, CSS 79.32 / 13.04 kB gzip,
  document 1.97 / 0.69 kB → **152.71 kB gzip per cold visit**. No per-route splitting.
- **Lighthouse mobile (local, simulated throttling, three runs):** perf **70 / 75 / 76**, a11y 100,
  best-practices 100, SEO 100, CLS 0, FCP 3.7 s, LCP 3.8–3.9 s, TBT 240–380 ms.
- **Three.js/R3F:** `three@0.188.0` and `@react-three/fiber@9.8.2` are **MIT** (licence read in the
  installed packages). A lazy, route-only spike produced a **947.40 kB raw / 254.35 kB gzip** chunk —
  1.8× the whole V1 bundle. First WebGL frame: 39 ms warm, 192–662 ms cached under 4G throttling; one
  cold throttled run did not mount within 5 s. No-WebGL fallback rendered in 8–11 ms unthrottled.
  **Verdict: not for the V2 build.** V2 ships a procedural 2.5D lane (DOM + SVG + CSS, 0 kB added).
- **Node editor:** the checker contract is a flat typed `Design` (23 fields) with a JSON ruleset of
  10 rules (`v1`). A free-form node graph is not a contract the engine evaluates. **Verdict: structured
  interactive canvas** bound to `Design`, with Validate calling the unchanged `evaluate()`.

## Creative direction in short

**Optical Bench** — a data-engineering laboratory where the stream is a beam through five stations,
and the Lens is a precision reticle. Two self-hosted OFL faces (Space Grotesk + JetBrains Mono). Light
"Daylight workbench" and dark "Darkroom" palettes designed independently (tokens `v2.color.*`). Flat
surfaces, one hairline, one glow (the beam), one brass accent (the Lens only). Forbidden: glassmorphism,
gradient soup, card-grid sameness, decorative motion, generic AI/chat looks, tracked uppercase eyebrows.
Motion keeps the contracted 180 ms entrance / 120 ms press / 240 ms movement, a 360 ms scene move at
most, no layout shift, instant collapse under reduced motion.

**Lens** — eight states (`idle`, `explaining`, `validating`, `processing`, `waiting`, `warning`,
`failure`, `recovery`), each a pure function of a real application signal. Reads the scenario engine,
the rule engine, the workspace API and the replay classifier; no LLM, no chat, no fabricated reasoning.

## Design-system and assistant contracts

- `v2` tokens cover surfaces, ink, rules/focus, accents, six states, chart series, type scale/tracking,
  space rhythm, radii, control/icon sizes, motion and elevation. `scripts/design_check.py` was extended
  to verify V2 contrast in both appearances and the CVD ramp; it passes.
- `design-system/MASTER.md` §17 lists every component with props, states and owning file.
- Ownership map: Phase 2 Landing/Lens/onboarding, Phase 3 Pipeline Lab, Phase 4 Architecture Studio,
  Phase 5 Workspace/Recorded Runs, Phase 6 Integration/QA — each owns disjoint route files plus a new
  stylesheet; only Phase 1/6 touch tokens.

## Phase plan

1. Phase 2 — Landing + Lens + onboarding (concept 01/02/03).
2. Phase 3 — Pipeline Laboratory (concept 04).
3. Phase 4 — Architecture Studio (concept 05).
4. Phase 5 — Workspace + Recorded Runs (concept 06/07).
5. Phase 6 — Integration, QA, performance comparison, 90 s walkthrough, before/after screenshots,
   both themes, responsive evidence, integrated SHA, known limitations.

Each phase has explicit acceptance gates in `docs/V2_PLAN.md`.

## Skills applied

Read in full: `emil-design-eng` (added `:active` press feedback, hover gating, strong ease-out token `cubic-bezier(0.23,1,0.32,1)`), `build-web-data-visualization` (layered DAG topology, directional connectors, SR outline, claim chart headings), `game-studio` (`game-ui-frontend`, `react-three-fiber-game` HUD budget), `ui-ux-pro-max` (its design-system query returned a generic FAQ + dark-OLED + green CTA
and Google Fonts CDN; rejected the landing/palette/CDN, adopted the mono data face), `impeccable` 4.13.1
(modes and "verify by looking"; its binary launcher was not invoked), `frontend-design` org-scope
(its generic-default list removed the cream/terracotta and near-black/neon ideas and the uppercase
eyebrows). `chrome-devtools` MCP reported connected but its skills/tools did not surface in this session; the repo CDP harness was used instead. `webapp-testing` was not surfaced in this session. No standalone Three.js or Motion skill is installed.

## Concept renders and design-quality evaluation

Seven pages × light/dark × 1440×900 and 390×844 = 28 PNGs, axe **0 violations**, **0 px** overflow in
all cases (`evidence/v2_phase1_concepts_2026-12-28.json`).

Visual review (not a test result):
- **Hierarchy:** each surface has one clear primary object (the beam bench, the node canvas, the
  reconciliation strip); report/finding order is legible without hunting.
- **Depth:** the 2.5D perspective is subtle and collapses to a readable rail on mobile; no glass or
  fake shadow stacks. The darkroom theme reads as its own design rather than an inversion.
- **Typography:** Space Grotesk gives the product a distinct voice; JetBrains Mono aligns counters and
  hashes. Limits: static concepts only, no long-form density test yet; the mono face adds ~40 kB raw.
- **Consistency:** all seven share one chrome, one chip vocabulary and the same honest states.
- **Interaction:** the concept pages are real HTML/JS (stations selectable, lab steps advance, Lens
  states switch), not flat images.
- **Personality:** the aperture Lens and the beam are distinctive without a mascot or chat UI.
- **Known concept edges:** the fixed Lens card overlaps lower-right content at 390 (it is a dock; the
  build phase should allow collapse and bottom padding); the workspace chart is illustrative data
  shapes, not wired; fonts are bundled in the concept folder only until Phase 2.

## Risks

1. Font bytes vs Lighthouse budget — measure in Phase 2; drop the mono face first if needed.
2. V1 harnesses assert V1 CSS — each phase updates its own assertions in the same PR, never loosens them.
3. Lighthouse local variance (70–76) — compare like-for-like, several runs.
4. Static-host workspace honesty must remain (local-setup screen, no fake dashboard).
5. Scope creep into V3 — no chat, MCP, command palette or extra themes.
