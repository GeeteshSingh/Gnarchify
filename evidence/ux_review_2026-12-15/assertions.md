# GNAR-41 UX review — capture assertions (2026-12-15)

Base: http://127.0.0.1:5262 (built bundle served with `vite preview`; `vite dev` is unusable on this host)

## Route identity

| capture | data-route | h1 | capture id | screenshot sha256 |
| --- | --- | --- | --- | --- |
| playground-before-playback-1440x900 | playground | Pipeline playground | playground#normal step 0#1440x900 | 25a59545b6b2c139… |
| playground-mid-normal-1440x900 | playground | Pipeline playground | playground#normal step 2#1440x900 | 2a34b34cbc596b6c… |
| playground-mid-failure-1440x900 | playground | Pipeline playground | playground#source-failure step 3#1440x900 | 32fc99f42d79103e… |
| checker-findings-1440x900 | playground/architecture | Architecture checker | playground/architecture#high-rate stream, errors expanded#1440x900 | 60039da51978847d… |
| playground-before-playback-390x844 | playground | Pipeline playground | playground#normal step 0#390x844 | 4edd59e85ccbc47e… |
| playground-mid-normal-390x844 | playground | Pipeline playground | playground#normal step 2#390x844 | e3d2740c342713a7… |
| playground-mid-failure-390x844 | playground | Pipeline playground | playground#source-failure step 3#390x844 | 599ad9e595e3c709… |
| checker-findings-390x844 | playground/architecture | Architecture checker | playground/architecture#high-rate stream, errors expanded#390x844 | 6f691b0b55e9fb99… |

Distinct app routes: playground, playground/architecture
Distinct h1: “Pipeline playground”, “Architecture checker”
Unique capture ids: 8/8
Unique screenshot bytes: 8/8

PASS — no two captures share a capture id (route + state + viewport) or bytes; distinct app routes have distinct ids and h1 text.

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
| playground | 1440 | light | 0 | 0 (123 measured) |
| playground | 1440 | dark | 0 | 0 (123 measured) |
| playground | 390 | light | 0 | 0 (123 measured) |
| playground | 390 | dark | 0 | 0 (123 measured) |
| checker | 1440 | light | 0 | 0 (377 measured) |
| checker | 1440 | dark | 0 | 0 (377 measured) |
| checker | 390 | light | 0 | 0 (377 measured) |
| checker | 390 | dark | 0 | 0 (377 measured) |
