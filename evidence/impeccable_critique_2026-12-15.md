# Impeccable critique — Playground + Architecture checker workspaces (GNAR-41, 2026-12-15)

One critique for this material screen change, applied once. Captured with the CDP harness in
`frontend/scripts/ux-review-2026-12-15.mjs` (the installed skill's engine is not used here, per
`INSTALL-NOTE.md`). Examined: `playground-before-playback.png`, `playground-mid-normal.png`,
`playground-mid-failure.png`, `checker-findings.png` at 1440x900, plus the 390 captures in the same
folder.

## Assessment

Mode is Operate for both surfaces: the visitor completes a task (step a scenario; check a design).
Both now lead with the working surface rather than prose, which is the right hierarchy. Restraint and
scannability are the goal; the tokens, type scale and semantic state colours are unchanged.

## Findings

1. **Intro prose above the fold (fixed).** The toolbar carried a second descriptive sentence about
   the scenario. Replaced with a factual source line (`Wikimedia RecentChanges · SSE push · N
   scenarios on this source`), keeping the fold free of introduction.
2. **A vague fact label (fixed).** The selected-stage “This step” fact repeated a stage name. Now it
   shows the step's reason (`step.notes.why`), so the panel explains why the state is what it is.
3. **Checker diagram wrapped to a second row (fixed).** Five nodes at `auto-fit minmax(120px)` broke
   4 + 1 at the centre column width, breaking the left-to-right reading. Forced five columns with a
   tighter gap; mobile stacks to two columns with arrows hidden.
4. **Failure legibility (verified, no change).** One red Collect, four amber dependants, all other
   chrome neutral; the selected-stage ring is independent of state tone, so a failed selected stage
   still reads as selected.
5. **Reconciliation placement (verified, no change).** The arithmetic sits in the step panel at a
   caption size with the operands in tabular numerals; it stays visible without competing with the
   stage tiles.
6. **Findings density (verified, no change).** Severity groups with counts above an expandable list
   keep the right column scannable; a single row opens inline without shifting the diagram.

## Not changed

No palette, type, spacing token or component convention was altered. The checker's guarantee
disclaimer and limitation list remain verbatim. Residual risk: at very narrow desktop widths the
centre diagram's five columns become cramped; the 767px breakpoint switches to a two-column stack,
which the 390 capture exercises.
