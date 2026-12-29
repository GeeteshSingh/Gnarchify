# Performance gate — before / after (2026-12-29, after the founder's review)

Same device, same harness, same server type (`python3 -m http.server`, HTTP/1.0), Lighthouse
12.8.2, Chrome 159 headless with SwiftShader, mobile form factor, simulated throttling.
Before = commit `cf10bab` (Phase 2A: one V1+2A bundle, no hero shell), built in a temporary
worktree of that commit. After = commit `810c6ae` (current branch head), built in the working
tree. An orphaned headless Chrome from the Phase 1 spike (`/tmp/spike-chrome4`, CDP 9491, ~130 %
of a core for over a day) was killed before these runs; load average was still ~4.8 from other
work on the laptop.

## Lighthouse mobile on `/` — three consecutive runs each

| run | BEFORE perf | AFTER perf |
|-----|-------------|------------|
| 1 | 61 | 100 |
| 2 | 44 | 94 |
| 3 | 56 | 99 |
| median | **56** | **99** |

| metric | before (median / range) | after (median / range) |
|---|---|---|
| Performance score | 56 (44–61) | **99** (94–100) |
| LCP | 5.6 s (5.5–5.6) | **1.7 s** (1.5–1.7) |
| FCP | 5.1 s (5.1–5.2) | 1.7 s (1.5–1.7) |
| TBT | 410 ms (290–1030) | **80 ms** (60–260) |
| CLS | 0 | 0.001 |
| Speed Index | 5.1 s | 1.7 s |
| Total page weight | 762 KiB | **420 KiB** |
| Accessibility / best-practices / SEO | 100 / 100 / 100 | 100 / 100 / 100 |

The Phase 2A evidence file recorded the same before-state on the same day as performance 50,
FCP 5.1 s, LCP 5.4 s, TBT 670 ms, CLS 0 — consistent with these runs.

## Bundle

| asset | before | after |
|---|---|---|
| Initial JS | 542.69 kB raw / 157.03 kB gzip (single chunk) | 293.94 kB raw / **89.55 kB gzip** |
| Initial CSS | 116.73 kB raw / 19.05 kB gzip | 47.32 kB raw / 8.55 kB gzip |
| Lazy stage renderer | — | 16.02 kB / 5.90 kB gzip |
| Lazy routes (V1 workspace shell + 13 routes) | — | largest 60.27 kB / 17.81 kB gzip |
| Fonts | 101 kB woff2 | 61.6 kB woff2 (subset to the 121 used characters) |

## Memory (fresh page per run, CDP `Performance.getMetrics`, 4.5 s after load, 412×823)

| metric | before | after |
|---|---|---|
| JS heap used (median of 3) | 2.1 MB (1.8–2.1) | 2.2 MB (2.2–2.2) |
| DOM elements in the page | 155 | 158 |
| CDP `Nodes` metric (includes detached nodes) | 304 | 587 |

The CDP `Nodes` metric counts detached nodes; the static first-paint shell adds a few hundred
detached nodes when it is replaced on mount. Live DOM elements and the JS heap are within 5 % of
the before-state.

## Measurements that were discarded

Lighthouse on the pre-split build through the keep-alive static server failed with
`LanternError: NO_LCP` on every attempt (the same build measures LCP 5.5 s through
`python3 -m http.server`, so the trace, not the app, was the failure). All numbers in the tables
above come from the plain `python3 -m http.server` harness used for the Phase 2A baseline.
