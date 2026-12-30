# Flume — refined art-direction targets

Final art-direction refinement checkpoint for the V2 **Flume** direction. Rendered visual
targets only: no product code, no slice change, nothing merged.

Gallery: `renders/v2-artboards/index.html` (thumbnails link to the full-size PNGs in
`renders/v2-artboards/png/`). Previous pass kept in `renders/v2-artboards/archive/`; the
side-by-side comparison is `png/07-compare.png`. Feasibility numbers:
`docs/V2_ARTBOARD_FEASIBILITY.md`.

## Settled direction

Flume is an **engineered instrument in a studio**. Five mechanisms on one machined rail, read
left to right in one pass (intake, hold, sift, read, send); emission carries state and the
objects never move. Lumen is **Pebble** — a satin ceramic pod with a bolted optical visor —
and it always points at a mechanism and explains that mechanism's state. Headline unchanged:
“See the line before it breaks.”

Nothing here is a new identity: the five-stage architecture, the shared rail, the material
system and the palette are the same as the first pass.

## What the package contains

| # | Target | File | What it settles |
| --- | --- | --- | --- |
| 1 | Landing, desktop | `png/01-landing-desktop-{dark,light}.png` (1440×900) | Hero type, the line as the hero band, stage labels tied to the five mechanisms, Lumen reading Store, simulated-scenario marking. Light mode is a daylight studio. |
| 1 | Landing, tablet | `png/01-landing-tablet-{dark,light}.png` (834×1112) | Type block, full-width line band with tied labels, five-stage journey list. |
| 1 | Landing, mobile | `png/01-landing-mobile-{dark,light}.png` (390×844) | Own composition: stage pager (tap/swipe between stages), five touch stages, Lumen line, journey list — not a crop of desktop. |
| 2 | Mechanisms | `png/02-mechanisms.png` (2400×1864) | Five refined objects with material, geometry, function and state specs; labels tied by a leader; assembled line with aligned stage labels. |
| 2 | States | `png/03-states.png` (2400×2839) | Normal, backpressure, quarantine, source failure, recovery — same objects, emission only. |
| 3 | Lumen / Pebble | `png/04-lumen-pebble.png` (2400×1615) | Eight signal states, full size and 40 px, plus proportion, material and signal-language notes. |
| 4 | Workspace | `png/05-workspace-{dark,light}-{expanded,collapsed}.png` (1440×900) | Operational workspace; visualisation collapsible; separate occupancy and throughput charts; explicit scope, units, window and reconciliation; simulated marking. |
| 5 | Comparison | `png/07-compare.png` (2400×2610) | First pass vs refined targets, with the specific changes listed per row. |
| — | Visual system | `png/06-visual-system.png` (1600×2085) | Type, palettes, materials, lighting, spacing, elevation, states, motion. |

## Mechanisms (refined)

- **Collect** — three tapered glass intake horns (cone SDFs, shell thickness 0.02) with brass
  lip and throat rings, on a graphite manifold with a live throat. Flow beads sit inside the horns.
- **Store** — graphite drum with brass hour grooves and a glass window section: brass plates, a
  fill column tied to state, ceramic cap and lamp.
- **Clean** — sieve ring with brass trim, ten brass bars, a glass filter membrane, a graphite
  reject chute with brass lip and three reject beads.
- **Analyse** — brass edge cage with ceramic vertex caps, glazed core (shell) around a filament
  and three satellites, a graphite gyro ring and a brass outer ring.
- **Deliver** — emitter wheel: five tapered ceramic vanes, brass rim and index ring, glass tip
  beads with emissive cores, graphite hub.

Glass is rendered as a shell with a transmission pass (up to four glass hits per ray), so the
interior parts are seen through the glass rather than painted on. Lighting: back-left key at
~62°, front-right fill, warm rim; 4-tap AO, 20-step soft shadow from a cheaper occluder SDF;
fog cut to a far-horizon fade only (no haze in the mid-ground).

## Light mode is its own rig

Daylight: front-left key (0.62, 0.72, 0.50), weak fill, bright ground (`#f2f2ee`-ish), linear
tone curve instead of the dark theme's Reinhard compression, reflection weight 0.24 vs 1.0, no
vignette, no bloom. Materials were re-checked under it: graphite stays dark, ceramic reads
white, brass reads brass, signal glass stays saturated.

## Pebble — eight signal states

| State | Eyes | Gaze / posture | Trigger |
| --- | --- | --- | --- |
| Idle | round, small | level, dim bead | nothing to report |
| Explaining | full, near eye slightly larger | visor lifted, body leans in | Lumen is describing a stage |
| Validating | narrowed to slits | level | checking a record against the rule set |
| Processing | wide | gaze swept left | reading across the window |
| Waiting | half-lidded | visor dropped, body leans back | holding a record for a person |
| Warning | wide, amber | gaze to the stage | backpressure or a held queue |
| Failure | nearly closed, red | body drooped forward | the source stopped answering |
| Recovery | bright, open | body lifted | the line is coming back |

No mouth, no eyebrows, no hands; three motions only (visor lift, eye reshape, small lean).
Signal-driven and deterministic: the same state always produces the same pose.

## Workspace

Operations before visualisation. Left rail keeps V1's capability set (Overview, Sources,
Workspace, Pipeline health, Quarantine, Incidents, Records & fields, Reconciliation, Run
history). The visualisation collapses to one row of stage pills with per-stage numbers, freeing
the height for charts, the health table and the quarantine/alert list. Buffer occupancy (% of
capacity, Store only) and throughput (events/min, Deliver stage) are two charts with separate
axes and windows. Reconciliation is stated in the scope card: 6,180 = 6,104 + 7 + 69.

## Honest labelling

No “live” claims on illustrative data. The landing shows “Simulated scenario” in the chip, the
note under the CTA and the Lumen bubble; the workspace marks every KPI card, both chart headers
and the scenario selector as simulated, and the status line reads “Mode: Simulated scenario”.

## Weakest target

**Mechanism portraits (02).** The renders are still a single-bounce procedural studio: no true
occlusion between parts, no refraction through the glass (only a tinted transmission pass), and
the shadows come from a simplified occluder rather than the detailed SDF. Brass and graphite are
close to a production read; the glass horns in particular would gain most from a path-traced
pass. The **landing compositions (01)** remain the strongest of the set.

## How it was made, and how to re-render

- `gl/mechanisms.js` — five mechanisms; glass shells + transmission; two lighting rigs.
- `gl/lumen.js` — Pebble, eight states driven by `uState`, `uEye`, `uAspect`, `uLook`, `uLean`, `uLift`.
- `gl/studio.js` — fullscreen shader runner (WebGL, SwiftShader in headless Chrome).
- `src.html` + `render-src.mjs` — renders the stills in `src/` (one Chrome per frame, pool of 3).
- Artboard pages (`landing.html`, `mechanisms.html`, `states.html`, `lumen.html`,
  `workspace.html`, `compare.html`, `system.html`) compose those stills in HTML/CSS;
  `render.mjs` captures them into `png/`.

```
python3 -m http.server 8421   # in renders/v2-artboards (loopback)
node render-src.mjs           # ~10 min on this device under SwiftShader
node render.mjs               # ~50 s
```

Zero paid assets, no external fonts, no CDN; the two woff2 files are the slice's own faces.
