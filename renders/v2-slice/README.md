# Flume — LiveLens V2 vertical slice

**Direction in one line:** the pipeline is the viewport. A three-dimensional channel of moving records runs across
the page through five portal gates; the interface is a small set of instrument captions around it; the Lens is a
physical companion (ceramic shell, machined brass collar, glass aperture) that lives in the corner and reacts to
the same signals.

Conceptual slice only (`renders/v2-slice/`). No product route, token, engine or API contract changed. Data comes
from `assets/data.js`, generated from the real deterministic engine
(`frontend/src/playground/scenarios.ts` → `buildScenario()`), so every count, state word and note is real.

## Route map (serve the folder on any static port)

```
python3 -m http.server 8420 --bind 127.0.0.1 --directory renders/v2-slice
```

| Route | What it is |
|---|---|
| `/index.html` | Slice index: what this proves, measured facts, route map |
| `/landing.html` | Immersive landing — the whole first viewport is the channel. Scenario switch (Normal / Backpressure / Quarantine / Source failure), station inspection, "Run a failure" |
| `/pipeline.html` | Pipeline lab: step through every scenario, reconciliation, records held between stages, record ledger, and the **30-second failure/recovery walkthrough** (`?autoplay=1` starts it) |
| `/lens.html` | The Lens companion: raymarched orb, eight states with their real signals, docked and expanded preview, fallback notes |
| `/onboarding.html` | Guided first-source setup: choose one of three kinds, validate a sample, review what is kept, start |
| `/workspace.html` | Representative Engineering Workspace: metrics, claim-first chart, stage health, attention items, latest records |
| `/compare.html` | Side-by-side with the shipped V1 landing and the rejected Prism direction |

Query switches used by captures and the recording: `?theme=light|dark`, `?scenario=normal|backlog|quarantine|source-failure`,
`?step=N`, `?select=N`, `?lens=expanded|collapsed`, `?autoplay=1`, `?state=<lens state>`.

## Files

| File | Bytes (raw) | Role |
|---|---:|---|
| `assets/slice.css` | 39.6 kB | Proposed Flume tokens (light "Chalk", dark "Nightwater"), typography, layout, components |
| `assets/flume.js` | 21.3 kB | Perspective channel: JS projection, light WebGL points + quads, deterministic packet simulation |
| `assets/lens-gl.js` | 11.9 kB | Raymarched Lens orb (ceramic / brass / glass), 64-step SDF, 8 state looks, SVG fallback |
| `assets/lens.js` | 5.7 kB | Lens dock: landmark, live region, collapse / expand / escape, recovery timer |
| `assets/ui.js` | 2.0 kB | Theme toggle, formatters, state vocabulary |
| `assets/data.js` | 154.7 kB | Deterministic scenario dataset (generated from the engine; provenance comment retained) |
| `assets/fonts/` | 101 kB | Bricolage Grotesque + Geist Mono (variable, latin, OFL; licences included) |
| `capture.mjs` | — | 9 surfaces × 2 themes × 2 viewports: screenshot, axe, overflow, console errors → `shots/`, `capture-result.json` |
| `record.mjs` | — | Continuous recording of the tour via CDP screencast → `walkthrough.mp4` |
| `feasibility/` | — | Measured 3D approach comparison (`measure.mjs`, `results.json`, `FEASIBILITY.md`, spike sources) |
| `shots/` | — | Captures (36) and `ref/` V1 + Prism reference screenshots |

## Design system (proposed for this direction)

- **Type:** Bricolage Grotesque (display + interface, optical sizing) and Geist Mono (every number, state word,
  id). Self-hosted woff2, no CDN.
- **Light — "Chalk":** cool limestone `#e9ece6`, surface `#f7f8f4`, ink `#0b1416`, petrol signal `#0a5c63`,
  aqua flow `#0f7c76`, amber pressure `#9a5507`, rust quarantine `#7d4318`, failure `#a8231b`.
- **Dark — "Nightwater":** deep teal-black `#071113`, surface `#0d1d20`, ink `#e7f2ef`, aqua `#6fe7d0`,
  amber `#f0a93b`, failure `#ff8073`. The two palettes are designed independently, not inverted.
- **Depth:** a single key light from above-left; depth comes from perspective, occlusion of the channel and the
  orb's own shading. No glassmorphism, no decorative gradients, no glow except the flow and the Lens iris.
- **State vocabulary:** the six operational words with glyph + colour; stage states use the engine's own
  `working / degraded / failed / inactive` words.
- **Logo:** the approved V1 mark (wave line in a rounded square) is restored on every surface.

## How the channel maps to the engine

`Flume.configFromStep(step)` turns a scenario step into five gate states and throughputs
(`working 1 · degraded 0.4 · failed 0 · inactive 0.55`). Packets are seeded deterministically (hash, no
`Math.random`); their speed is limited by the nearest gate ahead, so when a gate is `degraded` or `failed` the
records physically bunch up behind it and tint amber. A `failed` gate closes with a red door; a quarantined
fraction (from `reconciliation.quarantined`) peels out of Clean down the outfall into the counted trap.
Reopening the gate drains the queue and the downstream gates turn green as the scenario says so.

## Measured feasibility

Full table in [`feasibility/FEASIBILITY.md`](feasibility/FEASIBILITY.md). Short version: Three.js + R3F is
**315.7 kB gzip**, Three.js + GLTFLoader is **160.1 kB gzip**, light WebGL orb is **4.3 kB gzip**, the light WebGL
channel is **6.6 kB gzip**, Canvas 2D is 0.7 kB (no lighting), SVG/CSS is 0.4 kB (kept as fallback). Light WebGL
is the chosen lane because it delivers real lighting, refraction and perspective at a fraction of the bytes.

## Checks

- `node renders/v2-slice/capture.mjs` — 36 captures (9 surfaces × light/dark × 1440×900 / 390×844): axe, horizontal
  overflow, console errors; results in `capture-result.json`.
- `node renders/v2-slice/record.mjs` — `walkthrough.mp4` (continuous recording of the tour, ~70 s).
- `node renders/v2-slice/feasibility/measure.mjs` — `feasibility/results.json`.
- No external network request at runtime; no runtime dependency; no bundler.

## Known limits

- Concept slice: the workspace is representative data from the deterministic engine, not a live runtime; the
  onboarding wizard previews its states and does not open a connection.
- The Lens uses one fragment shader instead of a modelled mesh; it reads as ceramic/brass/glass at the sizes here
  but is not a physically based renderer.
- Timings in the feasibility table are headless SwiftShader, not GPU numbers.
- Reduced motion freezes the channel on a still frame and the orb static; both still update on state change.
- Mobile shows the channel as a compact full-width band with no floating gate labels (the station rail below it
  carries the same numbers).
