# GNAR-41 UX review — capture assertions (2026-12-15)

Base: http://127.0.0.1:5274 (built bundle served with `vite preview`; `vite dev` is unusable on this host)

## Route identity

| capture | data-route | h1 | capture id | screenshot sha256 |
| --- | --- | --- | --- | --- |
| playground-before-playback-1440x900 | playground | Pipeline playground | playground#normal step 0#1440x900 | 90865e315d9f38d8… |
| playground-mid-normal-1440x900 | playground | Pipeline playground | playground#normal step 2#1440x900 | 35e7520e381a29b8… |
| playground-mid-failure-1440x900 | playground | Pipeline playground | playground#source-failure step 3#1440x900 | d79b156e0efe5786… |
| checker-findings-1440x900 | playground/architecture | Architecture checker | playground/architecture#high-rate stream, errors expanded#1440x900 | 60039da51978847d… |
| playground-before-playback-390x844 | playground | Pipeline playground | playground#normal step 0#390x844 | 387c454124cedb91… |
| playground-mid-normal-390x844 | playground | Pipeline playground | playground#normal step 2#390x844 | ff0faa1dcd3c9e15… |
| playground-mid-failure-390x844 | playground | Pipeline playground | playground#source-failure step 3#390x844 | 7a7d694f6060aae2… |
| checker-findings-390x844 | playground/architecture | Architecture checker | playground/architecture#high-rate stream, errors expanded#390x844 | 6f691b0b55e9fb99… |
| landing-playing-1440-light | landing | See the whole journey of live data. | landing#playing-light#1440 | f1933e00bf75a129… |
| landing-paused-1440-light | landing | See the whole journey of live data. | landing#paused-light#1440 | 91298b1bcd37f9c9… |
| landing-stepped-1440-light | landing | See the whole journey of live data. | landing#stepped-light#1440 | 9a69f6246f4f6642… |
| landing-degraded-1440-light | landing | See the whole journey of live data. | landing#degraded-light#1440 | 9529355591bb4a33… |
| playground-playing-1440-light | playground | Pipeline playground | playground#playing-light#1440 | 54fed17f51fa4152… |
| playground-paused-1440-light | playground | Pipeline playground | playground#paused-light#1440 | 13ccbf58bb8973d0… |
| playground-resumed-1440-light | playground | Pipeline playground | playground#resumed-light#1440 | cc5405e2ee644f78… |
| playground-stepped-1440-light | playground | Pipeline playground | playground#stepped-speed2-light#1440 | d1a6f46e12dbe810… |
| playground-scrubbed-1440-light | playground | Pipeline playground | playground#scrubbed-light#1440 | 4efe1bab77966023… |
| landing-playing-1440-dark | landing | See the whole journey of live data. | landing#playing-dark#1440 | b92820538ef2e99b… |
| landing-paused-1440-dark | landing | See the whole journey of live data. | landing#paused-dark#1440 | d5347a31ca3c0246… |
| landing-stepped-1440-dark | landing | See the whole journey of live data. | landing#stepped-dark#1440 | 98901796e44c4e2b… |
| landing-degraded-1440-dark | landing | See the whole journey of live data. | landing#degraded-dark#1440 | a37cbc766406872a… |
| playground-playing-1440-dark | playground | Pipeline playground | playground#playing-dark#1440 | 3126e13d26f06006… |
| playground-paused-1440-dark | playground | Pipeline playground | playground#paused-dark#1440 | ed08be9074b61717… |
| playground-resumed-1440-dark | playground | Pipeline playground | playground#resumed-dark#1440 | 394cc08739c95bbb… |
| playground-stepped-1440-dark | playground | Pipeline playground | playground#stepped-speed2-dark#1440 | f4383d382f51d053… |
| playground-scrubbed-1440-dark | playground | Pipeline playground | playground#scrubbed-dark#1440 | 4bf41982dea79bbc… |
| landing-playing-390-light | landing | See the whole journey of live data. | landing#playing-light#390 | 690caf176274785f… |
| landing-paused-390-light | landing | See the whole journey of live data. | landing#paused-light#390 | 81b97196955e845a… |
| landing-stepped-390-light | landing | See the whole journey of live data. | landing#stepped-light#390 | fc936eebebdf67cc… |
| landing-degraded-390-light | landing | See the whole journey of live data. | landing#degraded-light#390 | c4df4a5ea8258a21… |
| playground-playing-390-light | playground | Pipeline playground | playground#playing-light#390 | 65f9bc625fd15fb3… |
| playground-paused-390-light | playground | Pipeline playground | playground#paused-light#390 | 422a7489091103f9… |
| playground-resumed-390-light | playground | Pipeline playground | playground#resumed-light#390 | 4f2e68f25c46a005… |
| playground-stepped-390-light | playground | Pipeline playground | playground#stepped-speed2-light#390 | ae2299b56ab6dad5… |
| playground-scrubbed-390-light | playground | Pipeline playground | playground#scrubbed-light#390 | d852a6d0e71f6dd5… |
| landing-playing-390-dark | landing | See the whole journey of live data. | landing#playing-dark#390 | 20cc4f99fed0b81d… |
| landing-paused-390-dark | landing | See the whole journey of live data. | landing#paused-dark#390 | c66fbaba3e5ea577… |
| landing-stepped-390-dark | landing | See the whole journey of live data. | landing#stepped-dark#390 | 03fd0d40d50f8e98… |
| landing-degraded-390-dark | landing | See the whole journey of live data. | landing#degraded-dark#390 | 205dfc351ecb4871… |
| playground-playing-390-dark | playground | Pipeline playground | playground#playing-dark#390 | b007d06d87c7cdc5… |
| playground-paused-390-dark | playground | Pipeline playground | playground#paused-dark#390 | 273b40d6ac90844d… |
| playground-resumed-390-dark | playground | Pipeline playground | playground#resumed-dark#390 | 94ca81b1dc426d6f… |
| playground-stepped-390-dark | playground | Pipeline playground | playground#stepped-speed2-dark#390 | 93eb77e1ef630d39… |
| playground-scrubbed-390-dark | playground | Pipeline playground | playground#scrubbed-dark#390 | dc9bc9a50aaec503… |

Distinct app routes: playground, playground/architecture, landing
Distinct h1: “Pipeline playground”, “Architecture checker”, “See the whole journey of live data.”
Unique capture ids: 44/44
Unique screenshot bytes: 44/44

PASS — no two captures share a capture id (route + state + viewport) or bytes; distinct app routes have distinct ids and h1 text.

## First-viewport fit at 1440x900 (scrollY 0)

| P0 element | selector | top | bottom | right | inside viewport |
| --- | --- | --- | --- | --- | --- |
| title | main.pg h1 | 113 | 140 | 384 | yes |
| one-line explanation | .pg-lead | 119 | 159 | 863 | yes |
| scenario selector | #scenario-select | 198 | 234 | 309 | yes |
| source selector | #source-select | 198 | 234 | 536 | yes |
| primary playback control | .pg-transport [data-control="toggle"] | 200 | 232 | 633 | yes |
| step scrubber | .pg-scrub-range | 200 | 232 | 1028 | yes |
| speed control | .pg-secondary .seg | 200 | 234 | 1351 | yes |
| five-stage visualisation | .pg-flow | 344 | 476 | 1347 | yes |
| selected stage explanation | #pg-stage-detail | 505 | 664 | 788 | yes |
| current scenario status | .pg-status | 249 | 267 | 337 | yes |

Viewport 1440x900; document height 900px; all P0 elements fully inside without scrolling. PASS.

## Playback assertions (single toggle + scrubber)

- reset → {"index":0,"toggle":{"label":"Play","state":"play"}}
- step → {"index":1,"toggle":{"label":"Resume","state":"resume"}}
- play → {"toggle":{"label":"Pause","state":"pause"},"status":"Step 2 of 7 · Broker accepts the first records · playing at 1×"}
- pause → {"toggle":{"label":"Resume","state":"resume"},"status":"Step 2 of 7 · Broker accepts the first records · paused"}
- resume → {"toggle":{"label":"Pause","state":"pause"},"status":"Step 2 of 7 · Broker accepts the first records · playing at 1×"}
- speed → {"pressed":"true","speed":false}
- scrub to index 3 → {"index":3,"valueText":"Step 4 of 7: Gold windows close","toggle":{"label":"Resume","state":"resume"}}
- scrub to last step → {"index":6,"toggle":{"label":"Restart","state":"restart"}}

## Mobile first-control offset at 390×844

- playground toggle top: 224px (viewport 844px)
- landing primary CTA top: 253px (viewport 844px)

## Horizontal overflow

- landing-1440: none
- landing-390: none
- playground-1440: none
- playground-390: none

## Failure propagation

collect: failed · store: degraded · clean: degraded · analyse: degraded · deliver: degraded

## Accessibility

| route | width | theme | axe violations | painted contrast failures |
| --- | --- | --- | --- | --- |
| landing | 1440 | light | 0 | 0 (51 measured) |
| landing | 1440 | dark | 0 | 0 (51 measured) |
| landing | 390 | light | 0 | 0 (51 measured) |
| landing | 390 | dark | 0 | 0 (51 measured) |
| playground | 1440 | light | 0 | 0 (122 measured) |
| playground | 1440 | dark | 0 | 0 (122 measured) |
| playground | 390 | light | 0 | 0 (122 measured) |
| playground | 390 | dark | 0 | 0 (122 measured) |
| checker | 1440 | light | 0 | 0 (377 measured) |
| checker | 1440 | dark | 0 | 0 (377 measured) |
| checker | 390 | light | 0 | 0 (377 measured) |
| checker | 390 | dark | 0 | 0 (377 measured) |
