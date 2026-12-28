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

---

## 2. Data in Motion creative revision (GNAR-81, 2026-12-28)

Scope: three directions for Landing, Lens companion and Pipeline Laboratory plus Architecture Studio briefs and
the comparison gallery (`renders/v2-directions/`). No product code changed. Skills below were read in full in
this thread: `frontend-design` (org scope), `ui-ux-pro-max` (project), `impeccable` (project) and
`emil-design-eng` (org scope). The following records concrete decisions, not a list of names.

### 2.1 `frontend-design` — visual identity and composition

- **Grounded in the subject, then three plans reviewed before code.** Each direction was planned around a real
  data-engineering metaphor (watershed / optical instrument / transit operations) with its own palette, type and
  layout wireframe before any page was written. When the three plans all started to converge on "a row of five
  cards", the landing composition for each was revised: Tidal got an asymmetric watershed, Prism a centred
  statement + rail, Transit an operations board. This is the skill's two-pass plan-review rule applied.
- **Boldness spent in one place per direction.** Tidal spends it on the flowing watershed; Prism on the
  perspective rail; Transit on the station map. The rest of each direction is kept quiet: plain buttons, one
  geometry family, no repeated decorative cards.
- **Generic-default checks caught and removed.** Dropped the "eyebrow above every section" pattern from all
  three directions (replaced with short headings where they carry meaning); removed the "→" suffix from CTAs;
  avoided a white-card wall on pale grey by using directional surface systems; rejected the terracotta-on-cream
  generated default; Tidal and Transit use bespoke type pairings instead of the single default grotesk. The
  status word + glyph + colour pattern stays because V1/V2 accessibility requires it.
- **Writing as design content.** Headlines answer the five-second question in plain words ("Make every stage of
  your data pipeline visible.", "Every record has a route.", "See where your data flows — and where it pools."),
  with errors naming what happened and one next action. "Simulation", "Recorded evidence" and "Local runtime" are
  separate mode tabs rather than a disclaimer paragraph in the hero.
- **Failure states give direction.** The source-failure view says one direct failure, four affected, zero
  dropped and names the retry/offset rule, rather than showing a vague red state.

### 2.2 `ui-ux-pro-max` — usability and accessibility checks

- Ran `python3 .agents/skills/ui-ux-pro-max/scripts/search.py "real-time pipeline dashboard accessibility motion"
  --domain ux -n 5` (local data only, no network). Its top matches were **Motion Sensitivity**, **Reduced
  Motion**, **Excessive Motion** (high severity) and **Never Block Paste**.
- From those results: each direction allows only 1–2 animated elements per view (one flow/rail/dash element,
  never every card); every CSS file ends with a `prefers-reduced-motion: reduce` rule that removes motion and
  keeps the readable final state; no scroll-jacking or parallax; the mode tabs and state selectors are real
  buttons, not hover-only affordances; the Lab's seek/speed controls never block paste or focus.
- Priority-table checks applied directly: 44 px minimum targets on mobile (`.btn`, `.theme-btn`, `.scenario-btn`,
  `.state-btn`, `.mode-tab`, `.speed-btn`, `.nav a`, `.station`, `.rail-stage` are 44 px below 767 px);
  labels stay visible (no placeholder-only labels in the architecture inspector); status is conveyed by word,
  glyph and colour, never colour alone; focus-visible outline is present on every control; contrast fixes for
  small data labels came out of the axe pass, not from palette guesses.
- Rejected from the skill's palette/landing queries: any Google Fonts `@import` or CDN font (no third-party
  request), and a generic dark-OLED + green CTA look.

### 2.3 `impeccable` — modes, replacement vs refinement, and visual proof

- **Redesign replaces; it does not split the difference.** The rejected Optical Bench was treated as an
  anti-reference, not polished. Each direction redefines the visual world, type, palette, companion and layouts
  from a new premise; nothing of the round brass reticle or the blue-galaxy bench survives as a logo or motif.
- **Mode per surface.** Landing is Persuade (the journey is the hero, one decisive CTA), Pipeline Laboratory and
  Architecture Studio are Operate (scanability, state precision, native controls first), and the companion pages
  are Experience/Read hybrids (the artifact leads, explanation is short). This is why the Pipeline Lab shows the
  reconciliation identity beside the counters and why the Landing uses a single bold statement instead of a
  feature wall.
- **Visual verification, not test-only acceptance.** Its "verify by looking at the rendered result" rule drove
  the screenshot inspection loop: 64 captures were taken, key pages were opened and critiqued, and the result
  was four fixes (quarantine/accept gating until the engine actually processed records, full-text titles on
  truncated chips, removal of redundant aria-labels, contrast corrections, target sizes). A green axe run alone
  was not treated as visual acceptance.
- Its absolute bans were honored: no glassmorphism, no decorative gradient, no fake AI chat/thinking UI and no
  invented numbers. The companions are hand-drawn SVG with deterministic state geometry, not "AI mascots".

### 2.4 `emil-design-eng` — interaction and motion craft

- Pressable controls in all directions use `:active { transform: scale(0.97) }` (0.985 for large station/rail
  targets) with 120–160 ms transitions on transform and colour only; no `transition: all` anywhere.
- Hover styles are gated behind `@media (hover: hover) and (pointer: fine)`; focus-visible outlines are kept.
- Easing is the custom arrive curve `cubic-bezier(0.23, 1, 0.32, 1)`; UI durations stay under 300 ms; the only
  longer loop is a low-contrast flow/dash hint that stops under reduced motion and never drives state.
- State changes are transitions (interruptible), not restarting keyframe sequences, and are never attached to
  keyboard-only actions. The scenario playback advances whole engine steps rather than animating records
  continuously.
- The contract's stricter reduced-motion requirement (collapse to instant) takes priority over the skill's
  softer "gentler, not zero" preference, per the project's instruction hierarchy.

### 2.5 Other skills that were requested — availability recorded honestly

- **`build-web-data-visualization`** — skill files are not present in this thread's installed locations or disk
  search; no claim of use. Equivalent practices were applied from the repo's existing contract: a fixed
  left-to-right layered topology (no force layout), directional connectors, screen-reader topology summary,
  direct labels and data tables/values that match the headline, and the capture + axe verification loop.
- **`chrome-devtools`** — skill files and MCP tools did not surface in this session; not claimed. Browser
  diagnostics ran with the repo's CDP harness (`renders/v2-directions/capture.mjs`) on Chromium 1255: axe,
  overflow, 64 screenshots, and the companion spike timing bytes with network throttling and a no-WebGL launch.
- **`game-studio`** — not installed in this session; not claimed. The companion HUD/overlay budget from Phase 1
  was respected by design: companions sit in flow or as a small marker, never as an obstructive panel.
- **`webapp-testing`** — not installed; the CDP capture harness covers the same functional/visual acceptance
  intent for concept pages.
