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
  `color-contrast` as *incomplete* on this layout. The first version of that probe was wrong: it
  resolved SVG labels against the nearest opaque HTML ancestor, and it also measured chart `<title>`
  text that is never painted. It now composites against the painted `g.node > rect` for topology
  labels, treats chart labels as sitting on the panel, and skips `<title>`/`<desc>`. Re-measured
  with the fix, the topology labels read 14.34:1 (light) / 15.29:1 (dark) for the name and
  4.72:1 / 6.80:1 for the status line — matching the reviewer's numbers, where the old probe had
  claimed 5.54:1 / 6.41:1. Light tertiary ink was then darkened from `#68686e` to `#5f5f66`, lifting
  that status pair to 5.40:1 (chip text on panel 6.33:1) rather than shipping a 0.22 margin.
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

From `frontend_a11y_matrix_2026-12-06.json` (populated projection, 60 windows, one flagged):

- 32 cases = 2 appearances × 4 viewports × 4 routes; **axe violations: 0**; **measured rendered
  contrast failures: 0**; axe `color-contrast` still reported *incomplete* in all 32, which is why
  the independent measurement exists.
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
