# Held-out anomaly evaluation — 2026-12-06

Frozen estimator `1c6a8834334bf7e0`: 3-sigma-clipped std, 120 prior windows max, 60 minimum, c4 correction, threshold 3.5 (two-sided). Frozen in `docs/ANOMALY_ESTIMATOR.md` before this run; no parameter was changed here.

## Held-out method

- Means **25, 250, 2500** events/window, not used in dev selection.
- Seeds from `20261206`; disjoint from every dev seed.
- False alarms: 20 clean series x 1200 windows = 24,000 windows per mean.
- Spikes: 200 trials per (mean, magnitude) at 5σ, 6σ, 8σ, 10σ; a hit is the spike window or the next.
- Precision counts a flagged clean warm-up window as a false positive; with one spike per 180 windows that is a pessimistic precision, and real spike density is lower.

## Clean false alarms

| mean | scored | false alarms | per 1,000 (95% CI) | warm-up per 1,000 | steady per 1,000 |
|---|---|---|---|---|---|
| 25 | 22,800 | 19 | 0.833 (0.534–1.301) | 0.833 | 0.833 |
| 250 | 22,800 | 24 | 1.053 (0.707–1.566) | 0.000 | 1.111 |
| 2500 | 22,800 | 22 | 0.965 (0.637–1.461) | 0.833 | 0.972 |

Warm-up: the first **60** windows after a start/restart are `insufficient_baseline` and never flagged. The first 60 scored windows are shown separately above; the steady column is everything after them.

## Spikes: recall, precision and delay

| mean | spike | value | detected | recall | precision | delay 0 | delay 1 |
|---|---|---|---|---|---|---|---|
| 25 | 5σ | 50 | 200/200 | 1.000 | 0.870 | 200 | 0 |
| 25 | 6σ | 55 | 200/200 | 1.000 | 0.862 | 200 | 0 |
| 25 | 8σ | 65 | 200/200 | 1.000 | 0.877 | 200 | 0 |
| 25 | 10σ | 75 | 200/200 | 1.000 | 0.840 | 200 | 0 |
| 250 | 5σ | 329 | 200/200 | 1.000 | 0.909 | 200 | 0 |
| 250 | 6σ | 345 | 200/200 | 1.000 | 0.881 | 200 | 0 |
| 250 | 8σ | 376 | 200/200 | 1.000 | 0.885 | 200 | 0 |
| 250 | 10σ | 408 | 200/200 | 1.000 | 0.893 | 200 | 0 |
| 2500 | 5σ | 2750 | 200/200 | 1.000 | 0.885 | 200 | 0 |
| 2500 | 6σ | 2800 | 200/200 | 1.000 | 0.881 | 200 | 0 |
| 2500 | 8σ | 2900 | 200/200 | 1.000 | 0.922 | 200 | 0 |
| 2500 | 10σ | 3000 | 200/200 | 1.000 | 0.866 | 200 | 0 |

## 5σ detection immediately after warm-up

| mean | detected | recall |
|---|---|---|
| 25 | 200/200 | 1.000 |
| 250 | 200/200 | 1.000 |
| 2500 | 200/200 | 1.000 |

## Regression: original 20-window MAD on the same held-out data

| mean | estimator | clean FA/1,000 | 5σ recall | 5σ precision | delay 0/1 |
|---|---|---|---|---|---|
| 25 | frozen v2 | 0.833 | 1.000 | 0.870 | 200/0 |
| 25 | legacy MAD | 11.758 | 0.915 | 0.282 | 183/0 |
| 250 | frozen v2 | 1.053 | 1.000 | 0.909 | 200/0 |
| 250 | legacy MAD | 11.590 | 0.970 | 0.305 | 194/0 |
| 2500 | frozen v2 | 0.965 | 1.000 | 0.885 | 200/0 |
| 2500 | legacy MAD | 11.339 | 0.945 | 0.300 | 189/0 |

## Verdict

- False alarms: worst mean 250 at 1.053 per 1,000 (CI 0.707–1.566). The <=1/1,000 target is not met on its upper confidence bound.
- 5σ recall: worst 1.000 at mean 25; the >=95% target is met. Delay is 0 windows in every detected case.
- Warm-up: 60 unscored windows per start/restart; first-60-scored false alarms are in the table.
- Limits: stationary Poisson only; no diurnal cycle, no missing minutes, no over-dispersion; precision is measured at a deliberately high spike density.
