# GNAR-18 — visual refinement capture and verification (2026-12-06)

Host: opstree-Latitude-3410 (Linux x86_64). Branch `GNAR-18-visual` from `main`
`45e20bdc98b803cbd0279170f7e42f46dd565f89`. Renderer: Playwright 1.65.2 bundled
Chromium, headless, deviceScaleFactor 1. Frontend: vite 7.3.8 from this worktree,
proxying `/api` to a local read-only API.

## Runs

- **Main screens (Overview, Source Inspector, Alerts, mobile Overview).** Isolated
  broker `livelens-gnar18` on 127.0.0.1:9430; Wikimedia EventStreams source and a
  Silver consumer (`max_events` raised only for capture) over the default topic,
  state on tmpfs `/dev/shm/livelens-gnar18`. Ingest 10:02–11:07 UTC: 66 observed
  minutes, 123,464 records, `/metrics/anomalies` scored 6–10 windows with 1 flagged
  at capture. API on 127.0.0.1:8430, `LIVELENS_DATA_MODE=live`, live badge.
- **Pipeline healthy.** A second concurrent isolated live run `livelens-gnar18h`
  (topic `livelens.gnar18h.bronze.v1`, APIs 8435 / 8535) so the snapshot is genuinely
  below the documented 100,000-record Silver capacity: 7 green / 2 grey / 0 amber /
  0 red. The 66-window run is correctly amber at >100k records and is not relabelled.
- **Pipeline failure (isolated simulation).** API 8437 / 8537 with
  `LIVELENS_SOURCE_DB` pointed at a file that is not SQLite and `LIVELENS_DB` at a
  real recorded projection (1,099 records, < capacity). Source probe genuinely fails:
  1 red (`source:wikimedia.recentchange`), amber `bronze` (`depends on
  source:wikimedia.recentchange, which is red`), amber `silver`
  (`depends on bronze, which is amber`), amber `api` (`depends on silver, which is
  amber`); no downstream red.

## Captures

Commands (reusing `~/.capy/work/gnar17-capture/capture-playwright.mjs`; plans under
`~/.capy/work/gnar18-capture/`):

```
node capture-playwright.mjs plan-main.json      ~/.capy/work/gnar18-renders
node capture-playwright.mjs plan-pipeline.json  ~/.capy/work/gnar18-renders
node capture-playwright.mjs plan-failure.json   ~/.capy/work/gnar18-renders
```

14 images, 1440x900 and 390x844, light and dark. `gnar18_visual_review_2026-12-06_verify.json`
reports `checked: 14, failures: []` after decode, exact size, one `h1`, expected
heading/theme, no horizontal document overflow, and per-image node-status maps:
healthy 7 green / 2 grey; failure source red with bronze/silver/api amber.

## Chart bounds

`frontend/scripts/chart-bounds-check.mjs` asserts every `rect.bar` lies inside the
clipPath plot rect (x/y/width/height) and the tallest bar is not taller than the
plot, at 1440x900, 1024x768 and 390x844. `gnar18_chart_bounds_2026-12-06.json`:
Overview 79 bars and Alerts 27 bars at all three viewports, Source Inspector 60 bars
at 1440x900 (later viewports exhausted the API's shared concurrency budget before the
window request answered; the same chart component and the scale unit test cover the
geometry). `frontend/scripts/chart.test.mjs` asserts `top >= max` and every bar height
`<= plotH` for magnitudes 0–100,000.

## Accessibility / contrast

`gnar18_a11y_2026-12-06.json`: 32 populated cases (4 routes x 4 viewports x 2 themes),
0 axe violations, 0 painted-surface contrast failures; lowest painted pair 5.29:1 light
and 7.52:1 dark, and the probe self-test repaints node boxes and sees the failure.

The live flagged window aged out of the rolling baseline after late events changed an
earlier minute, so the axe/contrast run uses a deterministic 80-window fixture (real
event rows from the same run plus one injected spike) to keep the flagged path and the
threshold chart exercised. No incident, acknowledgement or alert history is fabricated.
The Alerts PNG itself is the live capture from the moment the real window was flagged.

## Batched critique

`evidence/impeccable_critique_gnar18_2026-12-06.md`. One finding applied once: mobile
chart text scaled below readability, fixed with a focusable 620 px-minimum scroll
wrapper; the follow-up axe run cleared `scrollable-region-focusable`.
