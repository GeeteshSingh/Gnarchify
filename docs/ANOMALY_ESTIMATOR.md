# Anomaly estimator freeze

Frozen at **2026-12-06T06:08:00Z**, before any held-out evaluation.

Configuration hash: **`1c6a8834334bf7e0`**
(sha256 of the canonical JSON of the parameters below, first 16 hex characters).

## Parameters

| Parameter | Value |
|---|---|
| estimator | 3-sigma-clipped standard deviation (`sigma_clipped_std`) |
| baseline limit | 120 prior observed windows |
| minimum baseline | 60 prior windows before a window is scored |
| clip | values farther than 3.0 sample standard deviations from the median are dropped before the scale is recomputed; if fewer than half the sample survives, the full sample is used |
| small-sample correction | c4 (`sqrt(2/(m-1)) * Gamma(m/2) / Gamma((m-1)/2)`) |
| centre | median of the baseline |
| score | `(count - median) / sigma` |
| threshold | 3.5 |
| tails | two-sided |
| statuses | `insufficient_baseline` before 60 prior windows; `zero_mad` when the scale is zero; otherwise `scored` |

The threshold did not move. 3.5 remains an uncalibrated operating point, not a
probability; the estimator change makes it closer to 3.5 standard deviations by
removing the small-sample bias and the high variance of a 20-window MAD.

## Why this configuration

Dev evidence only (the runs used to choose):

- The original 20-window MAD at threshold 3.5 measured **9.2–12.9 false alarms
  per 1,000** clean windows and **94.5–97.5%** detection of +5σ spikes
  (`evidence/anomaly_evaluation_2026-12-06.md`).
- A 120-window MAD with a `1 + 0.8/n` bias correction still measured
  **1.15–3.16 per 1,000** (`evidence/anomaly_evaluation_2026-12-06_b.md`).
- A 120-window sigma-clipped standard deviation with the c4 correction measured
  **1.03–2.01 per 1,000** with 100% +5σ detection at means 12, 120 and 1,000
  (`evidence/anomaly_evaluation_2026-12-06_c.md`).
- A minimum baseline of 60 was chosen rather than 30 so the first scored windows
  use a less noisy scale; the dev runs above used 30, so the held-out run tests
  this stricter warm-up.
- No parameter was chosen using the held-out means.

## Held-out design (not run at freeze time)

- Unseen baseline means: **25, 250, 2500** events/window.
- Fresh seeds derived from `20261206`, distinct from every dev seed.
- 24,000 clean windows per mean for the false-alarm rate; 200 spike trials per
  (mean, magnitude) for 5, 6, 8 and 10σ; warm-up measured separately.
- The original 20-window MAD is scored on the **same held-out windows** for the
  regression table.

## Change control

Any change to a parameter above requires a new hash, a new freeze entry and its
own evidence file. The held-out result is not used to tune this configuration.
Prior evidence files are preserved and never rewritten.

## Held-out result (recorded after the freeze; no tuning)

Run `scripts/evaluate_anomaly_heldout.py`, evidence
`evidence/anomaly_evaluation_heldout_2026-12-06.md` / `.json`. Fresh seeds
(`20261206` family) and unseen means 25 / 250 / 2500.

| mean | false alarms / 1,000 (95% CI) | +5σ recall | +5σ precision | delay |
|---|---|---|---|---|
| 25 | 0.833 (0.534–1.301) | 1.000 | 0.870 | 0 windows |
| 250 | 1.053 (0.707–1.566) | 1.000 | 0.909 | 0 windows |
| 2500 | 0.965 (0.637–1.461) | 1.000 | 0.885 | 0 windows |

The first 60 windows after a start/restart are `insufficient_baseline` and are
never flagged; first-60-scored false alarms were 0.833 / 0.000 / 0.833 per 1,000.
5σ detection immediately after warm-up was 100% at all means.

On the same held-out windows the original 20-window MAD measured 11.3–11.8
false alarms per 1,000, 91.5–97% +5σ recall and 0.28–0.30 precision.

**Verdict:** the <=1/1,000 target is **not met on the upper confidence bound**
(point estimates 0.83–1.05; mean 250 is above 1). Per the founder constraint the
configuration was not tuned again. AC-V1-10 stays not met with these numbers.

## Pre-registered v3 attempt (2026-12-06T06:21:00Z)

This is the one allowed second attempt. **v2 remains the shipped default**; v3 is
promoted only if the acceptance rule below is met.

Candidate hash: **`a098c344b3000014`**

| Parameter | v2 (shipped) | v3 (candidate) |
|---|---|---|
| estimator | sigma_clipped_std | sigma_clipped_std |
| baseline limit | 120 | **240** |
| minimum baseline | 60 | 60 |
| clip | 3.0 | 3.0 |
| small-sample correction | c4 | c4 |
| threshold | 3.5 two-sided | 3.5 two-sided |

Direction: the residual false alarms in v2 are small-sample noise in the scale;
a 240-window maximum reduces that noise without touching the threshold or recall.

Held-out design, fixed before the run and never used to choose v3:

- seed family **20261207**;
- means **50 / 500 / 1500** events per window;
- 24,000 clean windows per mean, 200 spike trials per (mean, magnitude) at 5, 6,
  8 and 10σ, and a warm-up run.

Acceptance rule (hard):

1. false-alarm **upper 95% confidence bound <= 1.0 per 1,000 at every mean**;
2. **+5σ recall 100%** at every mean;
3. **detection delay 0** in every detected case.

If any condition fails, v3 is rejected, v2 stays the default, AC-V1-10 remains
not met, and there is no further tuning.

At this commit the v3 held-out evaluation has **not** been run.

## v3 held-out result (recorded after the pre-registration; no tuning)

Run `scripts/evaluate_anomaly_heldout_v3.py`, evidence
`evidence/anomaly_evaluation_heldout_v3_2026-12-06.md` / `.json`. Seed family
20261207, means 50 / 500 / 1500, never used to choose v2 or v3.

| mean | estimator | FA / 1,000 (95% CI) | 5σ recall | 5σ precision | delay |
|---|---|---|---|---|---|
| 50 | v3 | 0.702 (0.432–1.140) | 1.000 | 0.755 | 0 |
| 50 | v2 | 0.746 (0.466–1.194) | 1.000 | 0.743 | 0 |
| 500 | v3 | 0.877 (0.568–1.355) | 1.000 | 0.823 | 0 |
| 500 | v2 | 1.009 (0.672–1.513) | 1.000 | 0.820 | 0 |
| 1500 | v3 | 0.702 (0.432–1.140) | 1.000 | 0.840 | 0 |
| 1500 | v2 | 0.833 (0.534–1.301) | 1.000 | 0.823 | 0 |

On the same windows the legacy 20-window MAD measured 10.5–13.3 false alarms
per 1,000, 94.5–97.5% 5σ recall and 0.21 precision.

**Verdict: v3 rejected.** The false-alarm upper confidence bound is 1.14–1.36,
above the required 1.0, at every mean; recall is 100% and delay 0, so the hard
constraints held but the false-alarm rule did not. v2 remains the shipped
default and AC-V1-10 remains not met. No further tuning.
