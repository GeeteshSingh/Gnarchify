# Landing Lighthouse mobile after Phase 2B (2026-12-29)

The lab route is lazy and two nav links were added to the Flume header (`#lab`). The landing's
mobile performance was re-measured on the final Phase 2B dist with the same harness as
`evidence/v2_phase2a_perf_2026-12-29.md` (`python3 -m http.server 8487`, Lighthouse 12.8.2,
Chrome 159, simulated mobile throttling).

## Final three consecutive runs

| run | performance | accessibility | best practices | SEO | FCP | LCP | TBT | CLS |
|-----|-------------|---------------|----------------|-----|-----|-----|-----|-----|
| 1 | 98 | 100 | 100 | 100 | 1.5 s | 1.5 s | 150 ms | 0.001 |
| 2 | 98 | 100 | 100 | 100 | 1.7 s | 1.7 s | 130 ms | 0.001 |
| 3 | 98 | 100 | 100 | 100 | 1.7 s | 1.7 s | 120 ms | 0.001 |

Gate: ≥ 90 mobile performance — met.

## Host-contention note (recorded, not hidden)

Six runs taken earlier in the same session, while an ffmpeg encode and harness runs were sharing
the laptop, scored 68 / 81 / 83 / 98 with TBT 630–820 ms; a one-day-old orphaned headless Chrome
from the Phase 1 feasibility spike (`/tmp/spike-chrome4`, CDP 9491) was also holding ~130 % of a
core at the time. The same dist measured 98 three times in a row once the host was quiet. The
app-side numbers (FCP/LCP 1.5–1.7 s, initial JS 89.55 kB gzip) were identical across all runs;
only main-thread time moved, which is the signal that it was host CPU, not the bundle.

No code was changed between the noisy and the clean runs.
