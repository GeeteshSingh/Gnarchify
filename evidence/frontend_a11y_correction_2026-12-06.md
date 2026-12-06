# Correction: the earlier zero-violation matrix claim was wrong

This file supersedes `evidence/frontend_hig_matrix_2026-12-06.json`,
`evidence/frontend_hig_matrix_2026-12-06.log`, `evidence/frontend_hig_matrix_rerun_2026-12-06.log`
and the accessibility sentences in `evidence/impeccable_critique_hig_2026-12-06.md`.

**Process correction.** In commit `6142261` I rewrote
`evidence/frontend_hig_matrix_2026-12-06.json` and its 16 `evidence/hig-*.png` screenshots in place
while this document claimed historical evidence was left unedited; that claim was false. The
original bytes of all 17 files have now been restored from commit `705591a`, so the historical
record again shows the empty-projection run exactly as it was published. The corrected populated
results live only in `evidence/frontend_a11y_matrix_2026-12-06.json` and the re-captured
`evidence/hig2-*.png` screenshots. Files are now only ever superseded, never overwritten.

**Second probe defect, and the run that replaces it.** The matrix in
`frontend_a11y_matrix_2026-12-06.json` was produced by a probe that still read `color` for SVG text,
so its SVG pairs were not real measurements. A new run with the corrected probe is published as
`evidence/frontend_a11y_matrix_painted_2026-12-06.json` with new `evidence/hig3-*.png` captures; the
older file is left in place as the record of what that run reported.

Run: API `PYTHONPATH=src LIVELENS_DB=<seeded projection> python -m uvicorn livelens.api:app --port
8029`, frontend `LIVELENS_FRONTEND_PORT=5193 LIVELENS_API_PORT=8029 npm run dev`, headless Chrome
with `--remote-debugging-port=9227`, then
`LIVELENS_FRONTEND_PORT=5193 SCREENSHOT_DIR=<dir> SHOT_PREFIX=hig3 node scripts/a11y-check.mjs`.
The projection was seeded locally with 60 minute windows (one at 43 counts), 200 events across
three sources and one quarantine row; nothing left the machine.

## What was wrong

1. **The matrix ran against an empty projection.** The committed JSON shows `tagCount: 0` and a
   window table with no rows in every case, because the projection had no minute counts at that
   moment. The Alerts table therefore never rendered, so its ARIA structure was never exercised.
   The claim "axe violations 0 across 32 cases" was true of an empty page and false as a statement
   about the screens.
2. **The Alerts table used an invalid ARIA table.** `div.row-item[role="row"]` contained spans with
   no `role="cell"`, which axe reports as `aria-required-children`. The reviewer reproduced this in
   all eight alerts cases once data was present.
3. **The harness could not fail on a missing fixture.** It asserted styling and overflow but nothing
   about data, rows, nodes or tiles, so an empty projection published as a full matrix.

## What changed

- `src/routes/Alerts.tsx` and the replay view now use native `<table>` markup with `<caption>`,
  `<thead>`, `<th scope>` and `<td>`; the ARIA row structure is gone.
- `scripts/a11y-check.mjs` fails when the API is in an error state, when Overview renders fewer
  than three metric tiles, when the topology has fewer than five nodes, when Alerts renders no
  anomaly row or no flagged row, or when the inspector has no classification.
- `scripts/a11y-check.mjs` also measures rendered text contrast itself, because axe reports
  `color-contrast` as *incomplete* on this layout. That probe has now been wrong twice, and both
  defects were found by review rather than by the harness:
  1. It resolved SVG labels against the nearest opaque HTML ancestor and also measured chart
     `<title>` text that is never painted. Fixed by compositing against the painted `g.node > rect`
     and skipping `<title>`/`<desc>`.
  2. It still read `getComputedStyle(el).color` for SVG text, which is **not** what SVG paints —
     SVG text paints with `fill`. Every topology label therefore measured the inherited HTML colour,
     so the figures previously credited to the probe (14.34:1 light / 15.29:1 dark) were the *name*
     line's pair repeated, and the status line was never actually measured. The repaint test below
     shows how exploitable that was: recolouring the node box to `rgb(150,150,150)` light /
     `rgb(100,100,104)` dark gives a true 2.14:1 / 2.41:1 while the old probe reported no failures.
     Foreground is now the computed `fill` when it is not `none` (composited with `fill-opacity`
     over the resolved background), and `color` only for HTML text; each failure records which of
     the two it used.
  - **Probe regression test (mandatory).** Before the focus phase the harness repaints every
    `g.node > rect.node-box` to `rgb(150 150 150)` (light) and `rgb(100 100 104)` (dark), and
    asserts that the probe now reports failures attributed to `fgSource: "fill"`, at least one
    below 3:1, and then that the failures clear once the repaint is removed. A probe that reads the
    wrong property or the wrong surface fails this phase and the run exits non-zero. Measured:
    light 8 boxes, 8 failures, worst 2.14:1; dark 8 boxes, 8 failures, worst 2.10:1.
  - Measured on the unmodified page with the corrected probe (`frontend_a11y_matrix_painted_2026-12-06.json`):
    node name 14.34:1 light / 15.29:1 dark; status line 5.38:1–5.80:1 light
    (Failed 5.38, Unknown 5.40, Degraded 5.80) and 5.93:1–8.73:1 dark (Failed 5.93,
    Unknown 6.80 on the raised box and 6.41 on the lighter box, Degraded 8.73); chart axis labels
    5.54:1 light. Light tertiary ink was darkened from `#68686e` to `#5f5f66` so the `Unknown`
    status line clears 4.5:1 rather than sitting at 4.72:1, and the lowest painted pair in either
    appearance is now 5.38:1.
- `scripts/states-check.mjs` verifies populated, loading, stale, error and empty separately, each
  against a service built for that state.

## Audit of earlier verification in this thread

| Earlier claim | Status |
|---|---|
| "12 axe runs, zero violations, contrast incomplete" (`frontend_accessibility_2026-12-06.log`) | Superseded. Those runs used the same invalid `role="row"` markup on a *populated* anomalies table, so the zero-violation result is not trustworthy. Re-verified now. |
| "6 browser runs, axe no violations" (`frontend_observations_2026-12-06.log`) | Same ARIA markup and same defect; superseded by the current matrix. |
| "Six e2e cases, axe no violations" (`frontend_local_run_e2e_2026-12-06.log`) | Ran with one seeded count and no flagged windows; the anomaly table was not exercised. Superseded. |
| Tone-mapping, replay integrity, streaming cap and adapter tests (`frontend_tone_fix_*`, `frontend_replay_*`, `frontend_stream_limit_*`) | Not affected: these are unit/browser assertions on specific elements that were present, not absence claims. |
| Fixture-mode screenshots (`desktop-*.png`, `mobile-*.png`) | Legitimately fixture-backed and labelled as such; they make no data claims. |

## Current, measured position

From `frontend_a11y_matrix_painted_2026-12-06.json` (populated projection, 60 minute windows with
a 43-count spike, one flagged window, 200 events; screenshots in `hig3-*.png`):

- 32 cases = 2 appearances × 4 viewports × 4 routes; **axe violations: 0**; **measured painted
  contrast failures: 0**, lowest painted pair 5.38:1 light and 5.93:1 dark; axe `color-contrast`
  still reported *incomplete* in all 32, which is why the independent measurement exists.
- Probe regression: repaint test passes in both appearances (fails on purpose, then clears).
- Keyboard: eight tab stops all paint a visible focus ring; Enter activates a topology node and
  changes the selection; `prefers-reduced-motion: reduce` leaves no animation or transition.

Limits stated plainly: the matrix guards check that data, rows, nodes and tiles are *present*, not
that the backend's underlying probe is *fresh* — freshness is the API's job (`freshness_deadline`),
and staleness of the page's own data is covered separately by the stale-state test. The contrast
probe cannot see text drawn by pseudo-elements, the current value of a `<select>`, or placeholder
text, so those are unmeasured rather than passing. The keyboard pass walks eight tab stops on the
Pipeline route only and uses Chrome's synthetic key events; it is not a screen-reader test.

Automated scans and a DOM-level contrast probe are **not** WCAG conformance. No conformance claim is
made.
