# LiveLens V2 Creative Direction — "Optical Bench"

Status: binding for every V2 phase. Written 2026-12-28. Supersedes the V1 "Instrument Slate" look for the seven
V2 surfaces; the V1 tokens stay in `design-system/tokens.json` until each route migrates.

This is not an enterprise dashboard theme. LiveLens V2 is a **next-generation interactive data-engineering
laboratory**: an optical bench where a data stream is a beam travelling through five stations, and the reader
can lean in anywhere with a focal lens.

---

## 1. The concept

**The product is light on a bench, measured in stations.** A live feed enters as a beam through Collect →
Store → Clean → Analyse → Deliver. Every surface is a view of that same bench at a different magnification.

| Surface | Magnification | What it shows |
|---|---|---|
| Landing | Far | The whole beam and its stations, interactive in the first viewport |
| Onboarding | Bench-setup | A guided first source configuration, step by step |
| Pipeline Laboratory | Mid | One scenario stepping through the stations, with counters that reconcile |
| Architecture Studio | Blueprint | A node graph of a proposed design, evaluated by the real ruleset |
| Engineering Workspace | Operating | The local runtime's real state, arranged around "now / attention / next" |
| Recorded Runs | Frozen frame | A verified recorded run, replayed against its own clock |
| Lens | Reticle | A focal assistant that points at the bench, never a character with opinions |

**The single memorable element is the beam.** One continuous luminous path links the stations. It is the only
thing allowed to glow, and its glow means one of two things: throughput is moving through it, or the Lens is
focused on that point. Everything else is quiet, precise and flat.

### Plan review against the brief (frontend-design skill check)
- *Dark + single acid accent; warm cream + terracotta; broadsheet hairlines; SaaS card kit; tracked ALL-CAPS
  eyebrows.* Each is a generated default the skill warns against. V2 rejects tracked uppercase eyebrows (V1's
  `eyebrow` pattern is retired), rejects terracotta-on-cream, rejects the rounded-card grid, and gives each
  theme its own designed palette rather than a near-black plus one neon. State labels stay uppercase only because
  V1's accessibility contract requires a word + glyph + colour and uppercase distinguishes the six state words from
  prose; they are small labels, not decorative eyebrows.
- *Spend boldness in one place.* That place is the beam and the Lens reticle. Charts, tables and forms stay
  disciplined.
- *Typography carries personality.* Two self-hosted open faces: Space Grotesk (display + interface) and JetBrains
  Mono (data). No webfont CDN; the files ship in the bundle, latin subset only.

## 2. Spatial depth

Depth comes from **layered planes and perspective, never blur**.

- Three planes: **bench** (canvas), **stage** (panel surface, one step up), **instrument** (interactive nodes,
  tables and the Lens, highest).
- The pipeline is drawn in a 2.5D isometric projection using CSS `transform: perspective()` on a flat plane and
  SVG paths. It is decorative perspective only — it never rotates a data table, never tilts text, and has a
  complete 2D fallback: at `prefers-reduced-motion: reduce`, below `breakpoint.md`, and wherever WebGL/CSS 3D is
  unavailable, the same nodes render as a straight horizontal rail.
- No glassmorphism, no `backdrop-filter`, no translucent panels, no drop shadow under ordinary cards. A single
  elevation token (`v2.elevation.overlay`) is reserved for overlays; the Lens may use `v2.elevation.lens`.
- Light model: **one key light from above-left** in both themes. In the light theme it is daylight on a cool
  workbench (soft 1px top highlight on panels); in the dark theme it is a darkroom lamp (panels gain a 1px inner
  top edge, `v2.color.rule.hairline`). No ambient gradients behind content, no glow except the beam.

### 3D vs 2.5D verdict (measured, see `docs/V2_PLAN.md` §Feasibility)
Three.js `0.188.0` + React Three Fiber `9.8.2` are MIT and install cleanly, but their lazy chunk is **947 kB
raw / 254 kB gzip** — larger than the entire V1 bundle (139 kB gzip JS). The V2 lane is therefore **procedural
2.5D** (DOM + SVG + CSS perspective, **0 kB** added to the lazy budget, fully testable with axe and jsdom) with
the Lens rendered as an SVG aperture. Three.js stays an optional, route-lazy spike until an ADR proves a budget.

## 3. Typography pairing

| Role | Family | Token | Rules |
|---|---|---|---|
| Display and interface | **Space Grotesk** (variable, latin, OFL) | `v2.font.family.display` | Headings, labels, buttons, sentences. Sentence case. Display sizes tight-tracked. |
| Data | **JetBrains Mono** (variable, latin, OFL) | `v2.font.family.data` | Every number, id, hash, offset, duration, state label, code. Tabular numerals. |
| Fallback | system stacks | `font.family.sans` / `font.family.mono` | Used if the woff2 fails; never a CDN. |

Scale (px, from tokens): display 56 / 40, title 28, title-sm 20, heading 16, body 14, ui 13, caption 12, micro 11,
metric 32. Weights 400/500/600/700 only. Line length ≤ 72ch for prose. No italics except scientific species-style
references (not used). No tracked-out uppercase eyebrows; a section may carry a real heading instead.

Self-hosting: two woff2 files, `SpaceGrotesk-latin-wght-normal.woff2` (24.9 kB) and
`JetBrainsMono-latin-wght-normal.woff2` (39.5 kB), copied from `@fontsource-variable` packages, loaded with
`font-display: swap` and a `<link rel="preload">` on the two public routes. Total ≈ 64 kB raw; measured cost is
recorded in the V2 build evidence. If the performance budget is tight, the mono face is the one to subset or drop
to the system stack first.

## 4. Colour roles — two palettes designed independently

Light is **"Daylight workbench"**: cool mineral paper, white instruments, ink blue text, one cobalt interaction
accent, one brass Lens accent. Dark is **"Darkroom"**: deep blue-black field, blue-slate instruments, cool light
text, electric blue accent, warm optical brass for the Lens. They are *not* inversions: light relies on fill
contrast and hairlines, dark relies on thin top-edge highlights and a deeper canvas.

| Role | Light token / value | Dark token / value | Meaning |
|---|---|---|---|
| Canvas | `v2.color.canvas` `#EEF1F5` | `#0B1018` | The bench |
| Panel | `v2.color.panel` `#FFFFFF` | `#121924` | One question surface |
| Raised | `v2.color.raised` `#E5E9EF` | `#1A2431` | Hover/selected row, rail |
| Sunken | `v2.color.sunken` `#E9EDF2` | `#080C12` | Wells: JSON, payload, code |
| Ink primary | `v2.color.ink.primary` `#101418` | `#EDF1F6` | Body, values |
| Ink secondary | `v2.color.ink.secondary` `#414854` | `#B4C0D0` | Labels |
| Ink tertiary | `v2.color.ink.tertiary` `#5C6573` | `#8593A6` | Captions (AA) |
| Interaction | `v2.color.focus.ring` / `v2.color.accent.signal` `#1746C8` | `#8AB6FF` | Focus, links, selection |
| Lens brass | `v2.color.accent.lens` `#8A5A0A` | `#F2B64B` | Lens only — never operational state |
| States | `v2.color.state.<state>.fg/bg/border` | same token, dark values | The six operational states |

State colour is semantic, as in V1: `healthy`, `degraded`, `stale`, `replaying`, `failed`, `unknown`, each a
word + glyph + colour. Every pair is measured by `scripts/design_check.py` in both appearances. Chart series 1–6
reuse the validated CVD-safe ramp (`v2.color.chart.series.*`, minimum DE00 ≥ 8 under protan/deutan/tritanopia),
always with label, marker and dash redundancy.

## 5. Surfaces, borders, lighting

- Radii: chip 4 px, control 8 px, panel 16 px, surface 22 px, lens full. Nothing else.
- Panels are fills, not floating cards: no default shadow, 1 px `v2.color.rule.hairline` at most, and only on
  the side that encodes structure.
- A panel answers one question and renders real data or an explicit state. No nested panels, no panel scrollbars.
- The data-dense instruments (tables, charts) sit on `v2.color.panel`; the bench around them is `v2.color.canvas`.
- Focus is a 2 px `v2.color.focus.ring` with a 2 px offset; visible on every surface.
- Touch targets 44 px below 768 px; all controls reachable by keyboard.

## 6. Motion principles

The existing contracted motion system is preserved exactly: **content entrance 180 ms**, **press 120 ms**,
**movement/highlight 240 ms**, loading affordance deferred 150 ms, `prefers-reduced-motion` collapses every
duration to instant, and **no animation may shift layout** (CLS ≤ 0.02).

V2 adds one orchestrated, non-layout scene move, capped at `v2.duration.scene` (360 ms): the beam advances one
station and the Lens reticle travels with it. It plays only in response to real state changes (a step, a new
validation result, a mode change) and never loops as decoration. The Lens idle "breathing" uses a 2400 ms opacity
cycle that is paused when reduced motion is requested and when the tab is hidden. Route advances are instant;
scrubbers never animate.

Forbidden: parallax on scroll, hover lift/scale on rows, animated gradients, marquees, typewriter text, confetti,
spinners that outlive a pending call, any progress bar that is not tied to real progress.

Interaction craft (emil-design-eng, applied 2026-12-28): pressable controls carry a 120–160 ms
`scale(0.97)` `:active` feedback on transform only; hover styles sit behind
`@media (hover: hover) and (pointer: fine)`; transitions name exact properties (never `all`);
UI durations stay under 300 ms and use the strong ease-out arrive curve
(`cubic-bezier(0.23, 1, 0.32, 1)`, `v2.easing.arrive`). Keyboard-initiated actions never animate.

## 7. Explicitly forbidden

- Glassmorphism, `backdrop-filter`, translucent panels, frosted cards.
- Gradient soup: no multi-stop backgrounds, no mesh gradients, no purple/blue hero wash, no colour-glow borders.
- Card-grid sameness: no wall of identical rounded cards with one icon and one number.
- Decorative animation: nothing moves to look alive.
- Generic AI aesthetics: no chat bubbles, sparkles, "magic" wands, robot mascots, emoji, "Ask AI" pill, or a
  thinking-dots animation.
- Tracking-out uppercase eyebrows; numbered markers where there is no real sequence; "→" appended to CTA labels.
- Invented numbers, fabricated progress, confidence as a percentage, simulated task completion.

## 8. The Lens assistant

**What it is.** The Lens is LiveLens's own instrument of attention: a precision optical reticle that focuses on
the one thing worth explaining in the current real application state. It is not a character, has no face, no
voice, no personality quirks, and does not pretend to think. It is a **deterministic guide** bound to the
scenario engine, the architecture rule engine and structured knowledge already in the repo.

**How it looks.** An SVG aperture: an outer brass ring (`v2.color.accent.lens`), eight aperture blades, and a
central focal dot. It sits in a fixed dock (bottom-right on desktop, a bottom strip on mobile) and expands into
a card with a short title, one to three sentences, and (where applicable) one honest action.

### States (bound to real signals only)

| State | Visual geometry | Real application signal that drives it | What it may say |
|---|---|---|---|
| `idle` | Open aperture, slow brass breathing (opacity only) | Nothing selected; route mounted | "Pick a station, record or rule to inspect." |
| `explaining` | Ring contracts, a focus line points to the target node | A node/stage/record is selected, or a rule finding is opened | Explains the selected thing from the engine's own `explanation` / `whatHappened` / `why` text. |
| `validating` | Aperture brackets close to a square reticle | The checker is evaluating a design, or an input was just edited | States the rules being applied and what the result will depend on; never claims a result before evaluation. |
| `processing` | Rotating arc segment on the ring | A real pending `fetch` / single-flight request / step transition | "Reading the recorded run…" with a timeout escape. |
| `waiting` | Dimmed dashed ring, no rotation | Operation requires the user (blank required field, runtime needed, confirmation needed) | Names what is missing and where to supply it. |
| `warning` | Brass ring gains a notch and the degraded word | Engine reports `degraded` or a warning-severity rule fires (e.g. ARCH-004) | "...uses more than 75% of broker capacity." |
| `failure` | Ring is split, gap at the focus point, failed colour | Engine reports `failed`, HTTP error, integrity failure, timeout | Names the failure and the one recovery action. |
| `recovery` | Ring closes back from the gap in 240 ms | The previously failing signal returns to working (e.g. source answers again, retry succeeds) | "The source answered again. Catch-up is in progress." |

The full state machine, copy rules, accessibility and cost contract are in `docs/V2_ASSISTANT.md`.

**Iron rule.** Every Lens sentence must be derivable from a real value in the scenario engine, the rule engine,
the API response, or a constant in structured knowledge. There is no model call, no generated inference, no
"thinking" state, no simulated completion. A state without a real signal renders `unknown` ("not measured"),
not a guess. The Lens is visually and verbally distinct from the V3 generative AI investigator (if one is ever
added): no chat log, no free-text input, no "Ask me anything".

## 9. Copy voice

Plain verbs, sentence case, no filler. Errors say what happened and the next action; empties say what is absent
and what makes it appear. Banned words from V1 §14 still apply ("likely", "probably", "AI-powered", "smart",
"seamless", "unleash", "realtime"). Never write "LiveLens thinks" or "I believe"; the Lens reports what the engine
says.
