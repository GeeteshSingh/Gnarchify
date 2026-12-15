# GNAR-57 — restrained motion system

One shared motion layer, no animation library, no new dependency. Motion is reserved for
genuine state changes; input response, scrubbing and route changes stay instant. Every
animation collapses to instant under `prefers-reduced-motion: reduce` via the existing global
rule in `frontend/src/style.css`.

## Tokens and durations actually used

Durations come from the generated design tokens in `design-system/tokens.css` (rebuilt from
`tokens.json`). A small local alias layer in `style.css` names the three motion roles:

| Local token | Value | Design token | Role |
|---|---|---|---|
| `--motion-press` | 120 ms | `--duration-micro` | button pressed + hover colour shift |
| `--motion-select` | 180 ms | `--duration-standard` | in-place selection (stage card, chip, preset, tab) |
| `--motion-move` | 240 ms | `--duration-emphasis` | event movement, counter/validation highlight, details fade |

Easing uses the generated `--easing-standard` (0.2, 0, 0, 1), `--easing-enter` (0.16, 1, 0.3, 1).

> Fixed in this pass: `scripts/build_tokens.py` did not inherit a group-level `$type`, so the
> four `cubicBezier` easing tokens were emitted as literal arrays (`--easing-standard: [0.2, 0, 0, 1]`)
> — invalid CSS, which silently dropped every existing `transition: … var(--easing-standard)`.
> The generator now inherits `$type`, and `tokens.css` emits `cubic-bezier(0.2, 0, 0, 1)` etc.
> Token parity (`design_check.py`) still reports 0 problems.

## Where each applies

1. **Pressed feedback (120 ms)** — `.button`, `.action`, `.small-action`, `.seg button`,
   `.starter`, `.primary-pill`, `.nav`, `.icon-button`, `.playground-tabs a`, `.pg-stage-btn`,
   `.cw-tab`, `.cw-advanced-toggle`, `select`. `:active` adds a `translateY(0.5px)` and an inset
   shadow; transform only, so no layout geometry changes.
2. **In-place selection (180 ms)** — `.pg-stage-btn`, `.seg button`, `.starter`, `.cw-tab`,
   `.playground-tabs a`, `.public-nav a` ease `background-color`, `border-color`, `box-shadow`.
   The card grid, connectors and controls do not move.
3. **Event movement (240 ms)** — the landing hero event marker (`stage-event-in`: opacity +
   6 px glide inside its reserved slot) animates only when playback advances the event; the
   playground counter flash (`tally-highlight`) marks the stage whose count genuinely changed.
   Both are gated to TICK/STEP/PLAY; scrubbing, reset, scenario change and pause are instant.
4. **Brief highlight (240 ms)** — `tally-highlight` (counters) and `flash-highlight`
   (architecture validation result counters, re-keyed per evaluation): background/colour only,
   the number never moves.
5. **Expandable details (180 ms)** — `details[open] > :not(summary)` fades in `details-in`
   (opacity + 2 px). Native height change stays instant, so row geometry and scroll are stable.
6. **Instant scrubbing and route changes** — no transition on `.pg-scrub-range`; no transition
   on route mount. Measured: scrub input → visual response **18.6 ms** (frame time), handle
   `transition-duration: 0s`.
7. **Keyboard focus** — one `:focus-visible` ring (2 px `--color-focus-ring`, 2 px offset) on
   every interactive element, both themes.
8. **Reduced motion** — the global `* { transition: none !important; animation: none !important }`
   makes all of the above instant; the hero does not auto-play. Harness confirms stage
   `transition-duration: 0s`, scrub `0s`, event marker `animation-name: none`.

## Geometry (must stay within 0.5 px)

The extended `playground-harness.mjs` samples `.pg-stage` card boxes, `.pg-flow`, `.pg-controls`,
the status line and connectors **during and after** every step transition (mid-flight at ~16 ms,
settled at ~276 ms), across all four scenarios and at 1440/390 in both themes, plus landing
event-movement and the Degrade Clean toggle both ways. All samples hold within `MAX_DELTA = 0.5`
px (the transitions animate paint, never layout). See `playground-harness-transcript.json` →
`motion` for the recorded animation states.

## Deliberately not animated

- Page/route transitions, and the stage card grid, connectors and playback controls: never moved.
- The scrub handle following the pointer: instant, no transition.
- Layout/geometry (width, height, position) anywhere: only transform, opacity, colour and
  box-shadow are animated.
- The former infinite `event-pulse` dot and the unused `stage-flow` connector sweep were removed
  as continuous/decorative motion.

## Files

- `session-1440-light.webm` — 35.8 s continuous session, 1440×900, light (the required deliverable).
- `session-390-light.webm` — 35.8 s continuous session, 390×844, light.
- `capture-motion-recording.mjs` — committed encoder/capture script (`frontend/scripts/` copy).
- `feedback-rest.png`, `feedback-pressed.png`, `feedback-selected.png` — before/after feedback.
- `playground-harness-transcript.json` — extended harness transcript incl. the `motion` block.
- `gate-release.log` — full release gate run with the extended harness.
