# V2 Skill Audit and Workstream Assignment

Status: Phase 1 audit, 2026-12-28. Nothing below is claimed as used unless its `SKILL.md` was actually read in
this thread.

## 1. Installed and applied in Phase 1

| Name | Source | Version / pin | Install status | Applied to | What changed |
|---|---|---|---|---|---|
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill | pin `d13dcbe5d2ebc8c31b9bc140614fe3ca55e2634f` (MIT), in repo `.agents/skills/ui-ux-pro-max/` | installed, read `SKILL.md` in full; ran one local `--design-system` query | Skill audit; design-system check | Its query returned an FAQ/documentation landing, a dark-OLED palette with a green CTA and a Google Fonts `@import`. Adopted: the developer-tool instinct for a mono data face (JetBrains Mono). Rejected with reason: the landing pattern, the green accent and any CDN font (no third-party request; the product is a lab, not a FAQ). Confirmed our light/dark dual-palette and the "redundant markers" rule. |
| `impeccable` | github.com/pbakaus/impeccable | `SKILL.md` version 4.13.1, pin `fd00b34ef636a3b69b82e500b18370664dc9274e` (Apache-2.0), in repo `.agents/skills/impeccable/` | installed; read `SKILL.md` in full. Its launcher/scripts were not invoked (they may download a Rust binary and write `~/.impeccable`, which this cycle forbids). | Design quality gate and concept critique | Its modes (Persuade/Operate/Read/Experience) and "verify by looking at the rendered result" rule set the review standard used for the seven concepts. Its anti-pattern list informed the forbidden list in `docs/V2_CREATIVE_DIRECTION.md` §7. |
| `frontend-design` | Capy org scope (`~/.capy/drive/org-geetesh-s-workspace/skills/frontend-design/SKILL.md`) | listing `frontend-design@01M5ZEREX97W40WKNEBXA3QBE9` | installed, org scope; read in full in this thread | Visual direction + concept pages | Its "generic default" list caused three reversals: dropped the warm cream + terracotta idea, dropped a near-black + single acid accent, and removed tracked ALL-CAPS eyebrows from the concepts. It also forced the two-pass plan-review before writing the concepts and the "spend boldness in one place" rule (the beam + Lens reticle). |
| `ponytail` (distilled) | repo `AGENTS.md` (from pin `ebd8654c2c627f721eb8f9c0d1bd4090a29f9e10`, MIT) | v5.3.3 distilled to `AGENTS.md` | consumed as project instructions, not installed as a skill | Scope discipline | Kept Phase 1 to docs + tokens + renders; no speculative code; the 3D spike stayed outside the repo. |
| Capy system skill `make-a-deck` / `make-a-page` | Capy system skills | n/a | listed in the environment, not read (this job needed custom interactive concept pages, not a report page) | — | — |

## 2. Available in Capy's Explore catalog — pending the owner's add (not installed)

These were surfaced by the Captain; none are installed in this organization, so none were used.

| Listing | Kind | Would serve | Used instead |
|---|---|---|---|
| `emil-design-eng` | skill | design-engineer polish pass in Phase 6 | `frontend-design` + `impeccable` reading + our own visual review |
| `build-web-data-visualization` | plugin | chart polish in Phases 3/5 | existing SVG chart primitives + token ramp |
| `webapp-testing` | skill | Playwright-based QA in Phase 6 | existing headless Chrome CDP harnesses |
| `chrome-devtools` | plugin | browser inspection in QA | CDP harnesses + headless Chrome |
| `game-studio` | plugin | Three.js/Phaser | procedural 2.5D; Three.js spike done by hand |

No Three.js/R3F skill and no Motion/Framer skill is installed; the 3D verdict rests on the official package
documentation, installed licences read directly, and our own spike measurements.

## 3. Workstream → skill map for every future thread

| Workstream | Must read and apply | Notes |
|---|---|---|
| Visual direction and design-system maintenance | `docs/V2_CREATIVE_DIRECTION.md`, `frontend-design`, `ui-ux-pro-max` (search only) | Changes to tokens go through `scripts/build_tokens.py` + `design_check.py`. |
| 3D / 2.5D and the Lens | `docs/V2_CREATIVE_DIRECTION.md` §2–3 and §8, `docs/V2_ASSISTANT.md` | No 3D skill exists; follow the 2.5D path and the measured budget in `docs/V2_PLAN.md`. |
| Frontend interaction (Phases 2–5) | `frontend-design`, `impeccable` (new-work guidance in SKILL.md), `AGENTS.md` | Verify by looking at rendered screenshots, not only tests. |
| Data visualisation | `ui-ux-pro-max` chart guidance + `design-system/MASTER.md` §8 | Horizontal gridlines only, labelled thresholds, text alternative + data table. |
| Accessibility | `design-system/MASTER.md` §9, `frontend-design` (quality floor) | axe 0, painted contrast, keyboard, reduced motion. |
| Performance | `docs/PERFORMANCE_LIMITS.md`, `docs/V2_PLAN.md` §1 | Bundle budget compared to the V1 baseline; Lighthouse mobile ≥90 / a11y ≥95. |
| QA and acceptance | `impeccable` critique rubric (read `SKILL.md`; its engine scripts stay uninvoked), real headless-browser runs, visual inspection of every captured screen in both themes | **A green test suite is not visual acceptance.** QA must run the real build in a browser, capture 1440×900 and 390×844 in both themes, inspect the captures for hierarchy, depth, typography, spacing, state legibility and overflow, and record the verdict with the screenshots. |

## 4. Rules for skill use

- A skill is loaded only when the task needs it; its text is never copied into another agent's context.
- Do not install arbitrary scripts, grant permissions, or buy anything. `impeccable`'s compiled launcher and
  screenshot tooling stay unused unless the owner approves the download.
- A skill never overrides security, accessibility, the master spec or the evidence rules.
