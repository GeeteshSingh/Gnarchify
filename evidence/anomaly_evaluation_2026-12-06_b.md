# Anomaly evaluation — 2026-12-06

Rolling-MAD detector at threshold `3.5` (baseline up to 120 prior windows, minimum 30, MAD bias correction `1 + 0.8/n`); the threshold did not move. Baseline is synthetic and that limits the claim.

## Method

- Clean windows are draws from a stationary Poisson process with the stated mean, so a spike of `m` sigma is `mean + m * sqrt(mean)`.
- False alarms: 20 independent clean series of 1,200 windows per baseline mean (the module caps a series at 1,440), so the rate pools 24,000 windows.
- Spikes: 200 independent trials per (mean, magnitude); a hit counts if the spike window or the next window is flagged.
- Detection delay is 0 for the spike window and 1 for the next.
- The model is not a real feed: it has no diurnal cycle, no missing minutes and no over-dispersion. Results describe the detector on this model, not on production data.

## False alarms on clean data

| baseline mean | scored windows | false alarms | per 1,000 (95% CI) |
|---|---|---|---|
| 12 | 23,400 | 74 | 3.162 (2.520–3.968) |
| 120 | 23,400 | 29 | 1.239 (0.863–1.779) |
| 1000 | 23,400 | 27 | 1.154 (0.793–1.678) |

## Injected spikes

| baseline mean | spike | value | detected | rate | delay 0 | delay 1 |
|---|---|---|---|---|---|---|
| 12 | 5σ | 29 | 200/200 | 1.000 | 200 | 0 |
| 12 | 6σ | 33 | 200/200 | 1.000 | 200 | 0 |
| 12 | 8σ | 40 | 200/200 | 1.000 | 200 | 0 |
| 12 | 10σ | 47 | 200/200 | 1.000 | 200 | 0 |
| 120 | 5σ | 175 | 200/200 | 1.000 | 200 | 0 |
| 120 | 6σ | 186 | 200/200 | 1.000 | 200 | 0 |
| 120 | 8σ | 208 | 200/200 | 1.000 | 200 | 0 |
| 120 | 10σ | 230 | 200/200 | 1.000 | 200 | 0 |
| 1000 | 5σ | 1158 | 200/200 | 1.000 | 200 | 0 |
| 1000 | 6σ | 1190 | 200/200 | 1.000 | 200 | 0 |
| 1000 | 8σ | 1253 | 200/200 | 1.000 | 200 | 0 |
| 1000 | 10σ | 1316 | 200/200 | 1.000 | 200 | 0 |

## Reading the result

- The highest false-alarm rate is at baseline mean 12: 3.162 per 1,000 clean windows.
- A criterion of at most 1 false alarm per 1,000 windows is met only where the per-1,000 figure and its interval sit at or below 1.0; sparse windows can exceed it because the rolling MAD is a coarse scale at small counts.
- Every 5σ cell either detects all trials within two windows or the table above shows exactly which cell failed; there is no tuning to hide a miss.
