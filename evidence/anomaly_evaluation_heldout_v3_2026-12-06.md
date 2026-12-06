# Pre-registered v3 held-out evaluation — 2026-12-06

v2 `1c6a8834334bf7e0` (shipped) vs v3 `a098c344b3000014` (candidate: 240-window max) vs legacy 20-window MAD, scored on the same held-out windows.

Seed family **20261207**, means **50 / 500 / 1500** — never used to choose v2 or v3. No tuning after this run.

## Clean false alarms and 5σ behaviour

| mean | estimator | FA / 1,000 (95% CI) | warm-up / 1,000 | steady / 1,000 | 5σ recall | 5σ precision | delay 0/1 |
|---|---|---|---|---|---|---|---|
| 50 | v3 | 0.702 (0.432–1.140) | 0.000 | 0.741 | 1.000 | 0.755 | 200/0 |
| 50 | v2 | 0.746 (0.466–1.194) | 0.000 | 0.787 | 1.000 | 0.743 | 200/0 |
| 50 | legacy | 13.347 (11.969–14.882) | 14.167 | 12.593 | 0.965 | 0.212 | 193/0 |
| 500 | v3 | 0.877 (0.568–1.355) | 0.000 | 0.926 | 1.000 | 0.823 | 200/0 |
| 500 | v2 | 1.009 (0.672–1.513) | 0.000 | 1.065 | 1.000 | 0.820 | 200/0 |
| 500 | legacy | 10.502 (9.286–11.875) | 9.167 | 10.046 | 0.975 | 0.212 | 195/0 |
| 1500 | v3 | 0.702 (0.432–1.140) | 2.500 | 0.602 | 1.000 | 0.840 | 200/0 |
| 1500 | v2 | 0.833 (0.534–1.301) | 2.500 | 0.741 | 1.000 | 0.823 | 200/0 |
| 1500 | legacy | 10.711 (9.483–12.097) | 14.167 | 10.324 | 0.945 | 0.208 | 189/0 |

## All spike magnitudes for v3

| mean | spike | detected | recall | precision |
|---|---|---|---|---|
| 50 | 5σ | 200/200 | 1.000 | 0.755 |
| 50 | 6σ | 200/200 | 1.000 | 0.855 |
| 50 | 8σ | 200/200 | 1.000 | 0.810 |
| 50 | 10σ | 200/200 | 1.000 | 0.794 |
| 500 | 5σ | 200/200 | 1.000 | 0.823 |
| 500 | 6σ | 200/200 | 1.000 | 0.800 |
| 500 | 8σ | 200/200 | 1.000 | 0.855 |
| 500 | 10σ | 200/200 | 1.000 | 0.866 |
| 1500 | 5σ | 200/200 | 1.000 | 0.840 |
| 1500 | 6σ | 200/200 | 1.000 | 0.837 |
| 1500 | 8σ | 200/200 | 1.000 | 0.862 |
| 1500 | 10σ | 200/200 | 1.000 | 0.837 |

## Warm-up

First 60 windows after a start/restart are unscored for both versions. 5σ detection immediately after warm-up: v2 50: 1.000, 500: 1.000, 1500: 1.000; v3 50: 1.000, 500: 1.000, 1500: 1.000.

## Verdict

- v3 FAR upper bound <= 1.0 at every mean: **no**.
- v3 +5σ recall 100% at every mean: **yes**.
- v3 detection delay 0: **yes**.
- **v3 rejected; v2 stays the shipped default and AC-V1-10 remains not met**.
- No further tuning after this result. Limits: stationary Poisson only; precision at a deliberately high spike density.
