# Impeccable critique — GNAR-18 final visual set (2026-12-06)

Scope: the 14-image capture set `evidence/gnar18-*.png` and its DOM facts
(`evidence/gnar18_visual_review_2026-12-06_manifest.json`). One batched critique; no
second cycle on unchanged screens.

Method: as the local INSTALL-NOTE requires, the external Impeccable engine was not run
(`shot/live/generate` download an unauditable binary and write user-global state). The
critique was applied against the rendered DOM, pixel statistics, the design-system tokens
and the approved Apple-inspired identity, using the skill's cognitive-load checklist and
Nielsen heuristics. The frontend was not restarted or restyled.

## Cognitive load (0–1 failures = low)

| Item | Verdict |
|---|---|
| Single focus | Pass — Overview leads with metrics + Event activity; Inspector leads with the classification verdict; Alerts leads with flagged-window count + score chart |
| Chunking | Pass — metrics groups of three; provenance and method/limits behind `<details>` |
| Grouping | Pass — pipeline topology, legend and diagnostic split are visually distinct |
| Visual hierarchy | Pass — classification is now the largest single element on Inspector; provenance is secondary |
| One thing at a time | Pass — read-only screens, no competing actions |
| Minimal choices | Pass — three range buttons; one source selector |
| Working memory | Pass — raw source id and raw reason code stay next to their humanised copy |
| Progressive disclosure | Pass — provenance, method/limitations and chart data tables are expandable |

Failed items: 0 → low cognitive load.

## Nielsen heuristics (0–4)

1. Visibility of system status — 4. Status is semantic colour on node border, fill and icon;
   the selected node keeps its health border and adds a separate ring; stale/probe caveats are
   stated.
2. Match to the real world — 4. Human source names ("Wikimedia recent changes") and reason
   copy ("Continuous arrivals") lead; the raw code remains as secondary evidence.
3. User control — 3. Native `<details>` and range buttons; read-only graph by design.
4. Consistency — 4. One chart grammar (gridlines, clipped plot, axis title) across Overview,
   Inspector and Alerts; one status vocabulary.
5. Error prevention — 4. Empty states distinguish "no data" from "not enough history"; a chart
   scale that cannot exceed the plot.
6. Recognition over recall — 4. Axis titles state the range actually plotted; legend explains
   solid vs dashed edges.
7. Flexibility — 3. Partial ranges now render instead of being disabled.
8. Aesthetic/minimal — 4. Provenance and limitations are off the primary path; no gradients or
   shadows were introduced.
9. Error recovery — 3. Existing retry controls retained.
10. Help/documentation — 4. Method and limits moved into expandable sections, still visible on
    demand.

## Findings and disposition

- **P1 (fixed) — mobile chart text scaled below readability.** A 820-unit viewBox shrunk to
  390 px rendered 11 px labels at roughly 4.6 px. Fix applied once: the chart is wrapped in a
  focusable, horizontally scrollable region with a 620 px minimum, so labels stay near their
  intended size and the document still does not overflow at 390 px. The focusable wrapper also
  clears axe `scrollable-region-focusable`.
- **P2 (accepted) — the anomaly chart plots scored windows only.** Unscored windows have no
  score by contract; the caption states missing minutes are not zero and the flagged table
  carries the observed counts. Fabricating zero-height points would imply a score that does
  not exist.
- **P3 (accepted) — Overview repeats the plotted-minute count in a caption.** It names the
  plotted range rather than the selected range, which is the fix the review asked for.
- **P2 (accepted) — provenance sits below the fold on mobile.** That is the requested
  progressive disclosure; it is one native `<details>` away.

## Post-fix verification

`evidence/gnar18_a11y_2026-12-06.json`: 32 populated cases, 0 axe violations, 0 painted-surface
contrast failures; lowest painted pair 5.29:1 light and 7.52:1 dark. No further visual cycle was
run after this single application.
