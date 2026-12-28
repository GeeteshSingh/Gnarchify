# V2 Skill Audit and Workstream Assignment

Status: Phase 1 audit, 2026-12-28. Nothing below is claimed as used unless its `SKILL.md` was actually read in
this thread.

## 1. Installed and applied in Phase 1

| Name | Source | Version / pin | Install status | Applied to | What changed |
|---|---|---|---|---|---|
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill | pin `d13dcbe5d2ebc8c31b9bc140614fe3ca55e2634f` (MIT), in repo `.agents/skills/ui-ux-pro-max/` | installed, read `SKILL.md` in full; ran one local `--design-system` query | Skill audit; design-system check | Its query returned an FAQ/documentation landing, a dark-OLED palette with a green CTA and a Google Fonts `@import`. Adopted: the developer-tool instinct for a mono data face (JetBrains Mono). Rejected with reason: the landing pattern, the green accent and any CDN font (no third-party request; the product is a lab, not a FAQ). Confirmed our light/dark dual-palette and the "redundant markers" rule. |
| `impeccable` | github.com/pbakaus/impeccable | `SKILL.md` version 4.13.1, pin `fd00b34ef636a3b69b82e500b18370664dc9274e` (Apache-2.0), in repo `.agents/skills/impeccable/` | installed; read `SKILL.md` in full. Its launcher/scripts were not invoked (they may download a Rust binary and write `~/.impeccable`, which this cycle forbids). | Design quality gate and concept critique | Its modes (Persuade/Operate/Read/Experience) and "verify by looking at the rendered result" rule set the review standard used for the seven concepts. Its anti-pattern list informed the forbidden list in `docs/V2_CREATIVE_DIRECTION.md` §7. |
| `frontend-design` | Capy org scope (`~/.capy/drive/org-geetesh-s-workspace/skills/frontend-design/SKILL.md`) | listing `frontend-design@01M5ZEREX97W40WKNEBXA3QBE9` | installed, org scope; read in full in this thread | Visual direction + concept pages | Its "generic default" list caused three reversals: dropped the warm cream + terracotta idea, dropped a near-black + single acid accent, and removed tracked ALL-CAPS eyebrows from the concepts. It also forced the two-pass plan-review before writing the concepts and the "spend boldness in one place" rule (the beam + Lens reticle). |
| `emil-design-eng` | Capy org scope (`~/.capy/drive/org-geetesh-s-workspace/skills/emil-design-eng/SKILL.md`) | listing `emil-design-eng@01M5ZEQSPWQAPYFQW18BDPC4R0` | installed, org scope on 2026-12-28; read in full | Interaction craftsmanship, motion, responsiveness in the concepts and contract | Added `:active` press feedback (`scale(0.97)`, 160 ms transition on transform only) to buttons, stations, kind cards and the Lens orbit; gated hover styles behind `@media (hover: hover) and (pointer: fine)`; strengthened `v2.easing.arrive` to `cubic-bezier(0.23, 1, 0.32, 1)`; kept transitions property-specific (no `transition: all`) and under 300 ms for UI; kept the V1 contracted reduced-motion collapse (accessibility + existing contract outrank the skill's gentler-reduced-motion preference). |
| `ponytail` (distilled) | repo `AGENTS.md` (from pin `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`, MIT) | v5.3.3 distilled to `AGENTS.md` | consumed as project instructions, not installed as a skill | Scope discipline | Kept Phase 1 to docs + tokens + renders; no speculative code; the 3D spike stayed outside the repo. |
| Capy system skill `make-a-deck` / `make-a-page` | Capy system skills | n/a | listed in the environment, not read (this job needed custom interactive concept pages, not a report page) | — | — |

## 1b. Founder skill hierarchy (verbatim, 2026-12-28)

- `frontend-design` — primary creative direction and visual identity (installed).
- `ui-ux-pro-max` — usability, information architecture and design-system foundations (installed in repo).
- `impeccable` — independent design critique and refinement (installed in repo).
- `emil-design-eng` — interaction craftsmanship, motion, responsiveness.
- `build-web-data-visualization` — pipeline visualisation and Architecture Studio.
- `webapp-testing` — functional and visual acceptance.
- `chrome-devtools` — browser rendering, performance and interaction diagnostics.
- `game-studio` — optional reference for Lens character design and 3D interaction only.

Read the full SKILL.md of each available skill before applying it; where skills conflict, priority is
accessibility, functional correctness and performance first, then the approved LiveLens creative
direction. One cohesive visual identity; held disciplines: reject generic enterprise dashboards,
excessive card layouts, decorative gradients, repetitive borders and superficial AI aesthetics.

## 2. Plugins added during Phase 1 (read where available)

| Plugin / exact skill | Where it was applied | What changed |
|---|---|---|
| `build-web-data-visualization` — `node-link-and-diagram-layout`, `visualization-strategy-and-critique`, `accessibility-and-inclusive-visualization`, `testing-data-visualizations` (read in full) | Pipeline visualisation and Architecture Studio layout; concept critique; chart titles | Classified the Architecture Studio as a layered left-to-right DAG: fixed layer order (no force layout), visible directional connectors between stations, a screen-reader topology outline, and a mobile fallback that drops connectors and keeps the ordered nodes. Rewrote chart headings as claims ("No window scores yet — the 60-window baseline is not reached", "Events per window held between 11 and 16") and kept direct labels, data tables and non-hover alternatives. Recorded the deterministic-capture + axe test contract for visual QA. |
| `game-studio` — `game-ui-frontend`, `react-three-fiber-game` (read) | Optional Lens / 3D reference | Adopted the HUD area budget (the Lens dock stays under ~20% of the 390×844 viewport and has a collapse control) and confirmed R3F over vanilla Three.js if a future ADR ever enables 3D. The measured 254 kB gzip chunk verdict is unchanged. |
| `chrome-devtools` | Diagnostics | The MCP server reports connected (`tools.mcp.find`), but its skill files are not present on disk in this session and `search({ namespace: "chrome-devtools" })` returned no tools; no skill is claimed as applied. Rendering, overflow and axe diagnostics ran with the repo's CDP harness on Chrome 159 (`renders/v2-concepts/capture.mjs`). |

No Explore listing remains pending owner add.

### Updated workstream map with the new plugins

| Workstream | Additional skill to read | Applied |
|---|---|---|
| Data visualisation / Architecture Studio | `build-web-data-visualization` (`node-link-and-diagram-layout`, `visualization-strategy-and-critique`, `accessibility-and-inclusive-visualization`, `testing-data-visualizations`) | Read and applied; layered DAG, claim titles, SR outline, capture+axe test contract. |
| Future 3D / Lens | `game-studio` (`game-ui-frontend`, `react-three-fiber-game`) | Read as optional reference; HUD budget adopted, no 3D enabled by measurement. |
| QA / performance diagnostics | `chrome-devtools` (`chrome-devtools`, `chrome-devtools-cli`, `a11y-debugging`, `debug-optimize-lcp`, `memory-leak-debugging`) | MCP server connected but skills/tools did not surface in this session; CDP harness used. Read and apply in Phase 6 if available. |
| Functional and visual acceptance | `webapp-testing` (if surfaced), `impeccable` critique rubric | Phase 6. |

No Three.js/R3F skill was available in this thread other than `game-studio`'s `react-three-fiber-game` (read); the 3D verdict rests on
installed licences, the official package documentation and our own spike measurements.

## 3. Workstream → skill map for every future thread

| Workstream | Must read and apply | Notes |
|---|---|---|
| Visual direction and design-system maintenance | `docs/V2_CREATIVE_DIRECTION.md`, `frontend-design`, `ui-ux-pro-max` (search only) | Changes to tokens go through `scripts/build_tokens.py` + `design_check.py`. |
| 3D / 2.5D and the Lens | `docs/V2_CREATIVE_DIRECTION.md` §2–3 and §8, `docs/V2_ASSISTANT.md`, `game-studio` (`react-three-fiber-game`, `game-ui-frontend`) | Follow the 2.5D path and the measured budget in `docs/V2_PLAN.md`; R3F only behind a budget ADR. |
| Frontend interaction (Phases 2–5) | `frontend-design`, `impeccable` (new-work guidance in SKILL.md), `AGENTS.md` | Verify by looking at rendered screenshots, not only tests. |
| Data visualisation | `build-web-data-visualization` (layout, critique, a11y, testing) + `ui-ux-pro-max` chart guidance + `design-system/MASTER.md` §8 | Layered DAG for the studio, claim titles, horizontal gridlines only, labelled thresholds, text alternative + data table. |
| Accessibility | `design-system/MASTER.md` §9, `frontend-design` (quality floor), `build-web-data-visualization` (`accessibility-and-inclusive-visualization`), `chrome-devtools` (`a11y-debugging`) | axe 0, painted contrast, keyboard, reduced motion, text outline for diagrams. |
| Performance | `docs/PERFORMANCE_LIMITS.md`, `docs/V2_PLAN.md` §1, `chrome-devtools` (`debug-optimize-lcp`) | Bundle budget compared to the V1 baseline; Lighthouse mobile ≥90 / a11y ≥95. |
| QA and acceptance | `impeccable` critique rubric (read `SKILL.md`; its engine scripts stay uninvoked), `webapp-testing`, `chrome-devtools`, real headless-browser runs, visual inspection of every captured screen in both themes | **A green test suite is not visual acceptance.** QA must run the real build in a browser, capture 1440×900 and 390×844 in both themes, inspect the captures for hierarchy, depth, typography, spacing, state legibility and overflow, and record the verdict with the screenshots. |

## 4. Rules for skill use

- A skill is loaded only when the task needs it; its text is never copied into another agent's context.
- Do not install arbitrary scripts, grant permissions, or buy anything. `impeccable`'s compiled launcher and
  screenshot tooling stay unused unless the owner approves the download.
- A skill never overrides security, accessibility, the master spec or the evidence rules.
