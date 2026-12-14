# Batched design critique — playground (GNAR-35, 2026-12-14)

One pass over four captures, not repeated: `playground-backlog-light-390.png`,
`playground-quarantine-dark-1440.png`, `playground-source-failure-step-4-light-1440.png`,
`playground-normal-light-1440.png`.

## Verdict

Operate-mode surface, and the hierarchy holds: scenario → playback → journey → per-step evidence is
the order a visitor needs. The semantic tag colour (green/amber/red/grey/neutral) is the only colour
on the page besides the focus ring, so state reads instantly without decoration. SIMULATION appears
four times and never competes with the data for attention.

## Findings (batched)

1. **Disabled Pause text measured 2.38:1** against the raised surface in light mode. Fixed once:
   disabled playback buttons now use `--color-ink-tertiary` instead of `--color-ink-disabled`
   (`frontend/src/style.css`). This was the only painted-surface contrast failure in the harness.
2. **Stage cards align to the tallest card**, leaving whitespace under short evidence lines. Accepted
   deliberately: equal card heights make the five-stage path read as one row on desktop, and the
   alternative (masonry) would break the horizontal dependency read.
3. **Mobile journey becomes a long vertical list.** Accepted: at 390 each stage keeps its index and
   state chip, so the order and state remain scannable; collapsing cards would hide the evidence the
   scenario exists to show.

No further visual change was made after this pass. The four states, the SIMULATION chips and the
keyboard focus ring were verified in the same captures and by the harness.
