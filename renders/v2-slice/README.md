# Flume — LiveLens V2 vertical slice (revision 2)

**Direction in one line:** the pipeline is the viewport. A three-dimensional channel of moving records runs across
the first viewport through five **distinct** stations, the interface is a small set of instrument captions around
it, and the Lens is a two-eyed companion (**Lumen**) that lives in the corner and reacts to the same signals.

Conceptual slice only (`renders/v2-slice/`). No product route, token, engine or API contract changed. Data comes
from `assets/data.js`, generated from the real deterministic engine
(`frontend/src/playground/scenarios.ts` → `buildScenario()`).

## Route map

```
python3 -m http.server 8420 --bind 127.0.0.1 --directory renders/v2-slice
```

| Route | What it is |
|---|---|
| `/index.html` | Slice index: what this proves, measured facts, route map |
| `/landing.html` | Immersive landing — the first viewport is the channel. Scenario switch (Normal / Backpressure / Quarantine / Source failure), station inspection, "Run a failure" |
| `/pipeline.html` | Pipeline lab: step through every scenario, reconciliation, records held between stages, record ledger, and the **30-second failure/recovery walkthrough** (`?autoplay=1` starts it) |
| `/lens.html` | Lumen: the raymarched companion, eight states with their real signals, materials, docked preview |
| `/lens-sheet.html` | The eight states at 150 px and at 40 px |
| `/onboarding.html` | Guided first-source setup: choose one of three kinds, validate a sample, review what is kept, start |
| `/workspace.html` | Full-screen Engineering Workspace: cumulative metrics, claim-first chart, inspectable stages, incident evidence |
| `/compare.html` | Side-by-side: V1 landing, rejected Prism, first-pass Flume → this pass, both themes |

Query switches: `?theme=light|dark`, `?scenario=normal|backlog|quarantine|source-failure`, `?step=N`, `?select=N`,
`?lens=expanded|collapsed`, `?autoplay=1`, `?state=<lens state>`, **`?nogl=1`** (forces the Canvas 2D fallback),
`?demo=loss` (deliberate WebGL context loss after 4.2 s on the landing).

## The five stations are five different mechanisms

| Stage | Structure on the channel | What it says |
|---|---|---|
| Collect | Three converging intake streams with chevrons feeding the channel | ingestion from the source |
| Store | A buffered tank — three hoops and two posts; the fill marks drop when the gate slows | durable storage and buffering |
| Clean | A tilted sieve grid over the channel, with the quarantine outfall to the counted tray | validation, filtering, dedupe, quarantine |
| Analyse | An aggregation crystal (ring + apex + nadir); merged pulses leave it larger and fewer | transformation and aggregation |
| Deliver | A fan of outgoing rays to served endpoints | serving processed results |

A `failed` station closes the channel with a door; a `degraded` station tints amber and slows the stream so records
physically pile up behind it; a quarantined fraction peels out of Clean down the outfall into the tray.

## The Lens companion — Lumen

Raymarched in light WebGL: a satin ceramic shell, **two glass eyes** in machined brass collars (the left one
larger), a brass crest. Eight states set the iris colour, pupil aperture, eyelid opening, gaze offset and roll —
eyes widen on recovery, narrow on a warning, drop on a failure, spin while processing; a blink every 4.6 s; the
gaze follows the pointer. Idle float and tilt. The dock collapses to a 54 px button that keeps the state badge;
`prefers-reduced-motion` freezes motion and blinking; without WebGL (or with `?nogl=1`) it falls back to an inline
SVG of the same face.

## Rendering resilience

`assets/flume.js` owns two renderers that consume the same geometry buffer (projected quads + points):

- **WebGL** (default): perspective channel, five stations, packets, quarantine tray, merged pulses.
- **Canvas 2D**: identical projection and primitives, drawn with `CanvasRenderingContext2D`.

The 2D renderer takes over automatically when `getContext('webgl')` fails, when shader compile/link throws, on
`webglcontextlost`, or if a draw throws. State (scenario, step, selection, playback position) lives outside the
renderer, so the fallback continues from the same frame without a reset. `lens-gl.js` falls back to inline SVG on
the same events.

## Checks (all run by `capture.mjs`, results in `capture-result.json`)

- 78 captures: 13 cases × light/dark × 1440×900 / 768×1024 / 390×844, each full-page, with axe, horizontal
  overflow, console errors and a **pixel-coverage assertion** on the canvas region (the scene must paint; a bare
  canvas fails the run).
- 14 robustness checks: playback changes pixels, four theme toggles keep the scene painted, resize keeps it
  painted, real `WEBGL_lose_context` loss → backend switches to `2d`, coverage stays > 0.07, the scenario counts
  are unchanged across the switch and the fallback keeps animating, and client-side navigation into the pipeline
  lab paints.
- `record.mjs` → `walkthrough.mp4` (~67 s, 1440×900, h264): landing (light), backpressure (dark), quarantine
  (light), the 30-second failure/recovery walkthrough, the Lens state sheet, workspace, onboarding, recovery.
- `record-fallback.mjs` → `fallback.mp4` (~11 s): the landing with `?demo=loss`; WebGL context is lost at 4.2 s and
  the Canvas 2D renderer carries the same failure state without a gap.
- `feasibility/measure.mjs` → `results.json` + `FEASIBILITY.md` (Three.js + R3F 315.7 kB gzip, Three.js + GLTF
  160.1 kB gzip, light WebGL orb 4.3 kB, light WebGL channel 6.6 kB, Canvas 2D 0.7 kB, SVG/CSS 0.4 kB).

## Files

| File | Role |
|---|---|
| `assets/slice.css` | Proposed Flume tokens (light "Chalk", dark "Nightwater"), typography, layout, components, transitions |
| `assets/flume.js` | Channel model + WebGL renderer + Canvas 2D renderer + coverage/signature probes |
| `assets/lens-gl.js` | Raymarched Lumen orb (two eyes, eyelids, iris, crest), 8 state looks, SVG fallback |
| `assets/lens.js` | Lens dock: landmark, live region, collapse/expand/escape, inline mode on dense pages, mobile collapse |
| `assets/ui.js` | Theme toggle, formatters, state vocabulary, soft page transitions, deferred loading bar |
| `assets/data.js` | Deterministic scenario dataset (generated from the engine) |
| `assets/fonts/` | Bricolage Grotesque + Geist Mono (variable, latin, OFL; licences included) |
| `capture.mjs`, `check-region.py` | Capture + axe + overflow + paint + robustness harness |
| `record.mjs`, `record-fallback.mjs` | Continuous recordings |
| `feasibility/` | Measured 3D approach comparison (`measure.mjs`, `results.json`, `FEASIBILITY.md`) |
| `shots/` | Captures (78) and `ref/` V1, Prism and first-pass Flume references |

## Checks and honesty notes

- Workspace counters are **cumulative record counts** across the scenario steps, not rates; the chart is labelled
  "Cumulative records" and its claim is "Deliver serves 45 of the 115 records collected by step 7".
- Attention items are labelled **Simulated incidents** and separated from the current-state metrics.
- `source-failure` shows Collect as the only failed stage and the downstream stages amber — upstream
  unavailability is shown as a direct failure; downstream degradation is shown as affected, not failed.
- The onboarding wizard previews its states and opens no connection; the workspace is representative data from
  the deterministic engine, not a live runtime.
- Feasibility timings are headless SwiftShader, not GPU numbers; the recording samples the pipeline segment
  sparsely under software GL.

## Known limits

- The Lantern/Lumen face is a shader portrait (SDF raymarch), not a modelled mesh: at large sizes the eyelids are
  a plane cut across the eye sphere, so a blink reads as a lid dropping rather than a sculpted lid.
- The Canvas 2D fallback draws the same primitives but without additive glow (no blending mode), so the dark theme
  looks slightly flatter there.
- Once the WebGL renderer falls back, it stays on Canvas 2D for the session; GL is not re-attempted on
  `webglcontextrestored`.
- Mobile shows the channel as a compact band without floating station labels; the station rail carries the same
  numbers.
- Fonts are 101 kB raw of the slice; they are preloaded on every page and are not subset beyond latin.
