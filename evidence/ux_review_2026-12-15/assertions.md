# GNAR-41 UX review — capture assertions (2026-12-15)

Base: http://127.0.0.1:5261

## Route identity

| capture | data-route | h1 | screenshot sha256 |
| --- | --- | --- | --- |
| playground-before-playback | playground | Pipeline playground | 8c0a030d3aaff1b4… |
| playground-mid-normal | playground | Pipeline playground | f2aa21d1c5ffe7cf… |
| playground-mid-failure | playground | Pipeline playground | 83a38c58d5cf0417… |
| checker-findings | playground/architecture | Architecture checker | 60039da51978847d… |

Distinct routes: playground, playground/architecture
Distinct h1: “Pipeline playground”, “Architecture checker”
Unique screenshot bytes: 4/4

PASS — no two captures are byte-identical; distinct routes have distinct ids and h1 text; same-route captures differ by state signature.

## First-viewport fit at 1440x900 (scrollY 0)

| P0 element | selector | top | bottom | right | inside viewport |
| --- | --- | --- | --- | --- | --- |
| title | main.pg h1 | 113 | 140 | 384 | yes |
| one-line explanation | .pg-lead | 119 | 159 | 863 | yes |
| scenario selector | #scenario-select | 198 | 234 | 309 | yes |
| source selector | #source-select | 198 | 234 | 532 | yes |
| playback controls | .playback-buttons | 202 | 234 | 969 | yes |
| speed control | .pg-toolbar .seg | 200 | 234 | 1114 | yes |
| five-stage visualisation | .pg-flow | 334 | 454 | 1351 | yes |
| selected stage explanation | #pg-stage-detail | 475 | 634 | 788 | yes |
| current scenario status | .pg-status | 247 | 265 | 337 | yes |

Viewport 1440x900; document height 900px; all nine P0 elements fully inside without scrolling. PASS.

## Failure propagation

collect: failed · store: degraded · clean: degraded · analyse: degraded · deliver: degraded

## Accessibility

| route | width | theme | axe violations | painted contrast failures |
| --- | --- | --- | --- | --- |
| playground | 1440 | light | 0 | 0 (122 measured) |
| playground | 1440 | dark | 0 | 0 (122 measured) |
| playground | 390 | light | 0 | 0 (122 measured) |
| playground | 390 | dark | 0 | 0 (122 measured) |
| checker | 1440 | light | 0 | 0 (377 measured) |
| checker | 1440 | dark | 0 | 0 (377 measured) |
| checker | 390 | light | 0 | 0 (377 measured) |
| checker | 390 | dark | 0 | 0 (377 measured) |
