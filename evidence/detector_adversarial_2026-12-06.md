# Detector adversarial round

- Generated (UTC): 2026-12-05T20:12:03+00:00
- Frozen detector config hash: `b8fb072880a5cc1c` (tick 5.0s, confirm_ticks 3); hash unchanged, no threshold edited
- Fixture suite: `tests/fixtures/adversarial/adversarial_fixtures.json` sha256 `b37ff4f2608340e2b9adf0930828031702d82b2efc0b165c485af955aa8ac20d`
- Fixture author: independent fixture author (Capy subagent), working from RULE.md only (not the detector author)
- Generator: `adversarial_generate.py` sha256 `f3d883b6dc624c3929b47042bce4bb8f68d1e4ada5547a126be3120efeeaf5a8`
- Labelling rule: version 1 (`docs/DETECTOR_LABELLING_RULE.md`), sha256 `a599914efc48b41dd64247c8a2b3c399d56aef66be757735f66667a529fecdca`
- Calibrator: **none applied, none fitted here**
- Host: Linux-6.8.0-151-generic-x86_64-with-glibc2.39 | Python 3.12.3 | CPUs 8
- Fixtures 27 | scored samples 30 | events 36869 | wall 0.9s

## Headline

- Strict accuracy 1.000 (30/30 samples); lenient 1.000.
- UNKNOWN committed on 10/30 samples (0.333), of which 10 were the honest answer and 0 were abstentions.
- Confidence is an uncalibrated heuristic score; no reliability claim is made.

## Per category

| category | n | strict | lenient | UNKNOWN rate | abstain on definite | expected mix | committed mix |
|---|---|---|---|---|---|---|---|
| control | 4 | 4 | 4 | 0.00 | 0.00 | BATCH:1, MICRO_BATCH:1, STREAMING:2 | BATCH:1, MICRO_BATCH:1, STREAMING:2 |
| duplicate_and_delayed | 2 | 2 | 2 | 0.50 | 0.00 | STREAMING:1, UNKNOWN:1 | STREAMING:1, UNKNOWN:1 |
| irregular_micro_batches | 3 | 3 | 3 | 1.00 | n/a | UNKNOWN:3 | UNKNOWN:3 |
| overlapping_batches | 3 | 3 | 3 | 0.00 | 0.00 | MICRO_BATCH:2, STREAMING:1 | MICRO_BATCH:2, STREAMING:1 |
| periodic_event_driven | 5 | 5 | 5 | 0.20 | 0.00 | MICRO_BATCH:3, STREAMING:1, UNKNOWN:1 | MICRO_BATCH:3, STREAMING:1, UNKNOWN:1 |
| runtime_change | 6 | 6 | 6 | 0.17 | 0.00 | MICRO_BATCH:2, STREAMING:3, UNKNOWN:1 | MICRO_BATCH:2, STREAMING:3, UNKNOWN:1 |
| sparse_and_idle | 4 | 4 | 4 | 1.00 | n/a | UNKNOWN:4 | UNKNOWN:4 |
| transport_variants | 3 | 3 | 3 | 0.00 | 0.00 | MICRO_BATCH:3 | MICRO_BATCH:3 |

## Confusion matrix (expected rows, committed columns, final sample of each fixture)

| expected \ committed | STREAMING | MICRO_BATCH | BATCH | UNKNOWN |
|---|---|---|---|---|
| STREAMING | 8 | 0 | 0 | 0 |
| MICRO_BATCH | 0 | 11 | 0 | 0 |
| BATCH | 0 | 0 | 1 | 0 |
| UNKNOWN | 0 | 0 | 0 | 10 |

## Per class

| class | precision | recall | support |
|---|---|---|---|
| STREAMING | 1.000 | 1.000 | 8 |
| MICRO_BATCH | 1.000 | 1.000 | 11 |
| BATCH | 1.000 | 1.000 | 1 |
| UNKNOWN | 1.000 | 1.000 | 10 |

## Confusions (expected -> committed)

None.

## Raw confidence (uncalibrated heuristic score, not a probability)

raw_confidence is an uncalibrated heuristic margin in [0,1], not a probability. No calibrator was fitted on these results; fitting one here would be in-sample and would demonstrate nothing.

| group | n | mean | min | max |
|---|---|---|---|---|
| all correct | 30 | 0.723 | 0.169 | 1.000 |
| all incorrect | 0 | n/a | n/a | n/a |
| committed STREAMING | 8 | 0.817 | 0.169 | 0.945 |
| committed MICRO_BATCH | 11 | 0.833 | 0.833 | 0.833 |
| committed BATCH | 1 | 1.000 | 1.000 | 1.000 |
| committed UNKNOWN | 10 | 0.500 | 0.500 | 0.500 |

### Reliability table — shown to expose disagreement, NOT used to fit anything

| bin | n | mean score | accuracy |
|---|---|---|---|
| 0.1-0.2 | 1 | 0.169 | 1.000 |
| 0.5-0.6 | 10 | 0.500 | 1.000 |
| 0.8-0.9 | 13 | 0.838 | 1.000 |
| 0.9-1.0 | 6 | 0.941 | 1.000 |

Raw score vs outcome gap (ECE-style) 0.277. This is a measurement of miscalibration, not a calibration, and no calibrator is fitted on it.

## Label stability under small perturbations

Each perturbation removes, duplicates or nudges a small number of arrivals; it does not change which kind of process produced the stream, so a label change here is label instability, not a relabelling.

0/81 single perturbations changed the final label (rate 0.000).

No perturbation changed a final label.

## Decision-boundary margin audit

A larger closest-distance means the fixture sits further inside its region, so it says little about the boundary. Nothing here changes or proposes a threshold.

- Fixtures whose label flips within a 10% threshold change: 0/27
- Within 25%: 0/27; never flipped on the grid: 26/27
- Median closest flip distance: 0.600

| fixture | label | nearest threshold | threshold change that flips it | flips to |
|---|---|---|---|---|
| control-poisson-stream | STREAMING | none on the grid | unchanged (+-40%) | - |
| control-regular-stream | STREAMING | none on the grid | unchanged (+-40%) | - |
| control-micro-batch-10s | MICRO_BATCH | min_median_burst_size | 2 -> 3.2 | UNKNOWN |
| control-bounded-body-eof | BATCH | none on the grid | unchanged (+-40%) | - |
| periodic-flush-15s | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| periodic-flush-30s-busy | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| periodic-flush-60s-light | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| periodic-flush-empty-cycles | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| periodic-flush-trickle | STREAMING | none on the grid | unchanged (+-40%) | - |
| irregular-trigger-bursts | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| irregular-human-paced | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| irregular-wide-scatter-large-bursts | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| overlap-zero-gap-redelivery | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| overlap-mid-cycle-redelivery | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| overlap-redelivery-fills-gaps | STREAMING | none on the grid | unchanged (+-40%) | - |
| sparse-poisson-003 | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| stream-stops-dead | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| single-event-poll-45s | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| stream-trailing-silence | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| runtime-stream-to-microbatch | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| runtime-microbatch-to-stream | STREAMING | none on the grid | unchanged (+-40%) | - |
| runtime-stream-to-idle | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| duplicate-10pct-stream | STREAMING | none on the grid | unchanged (+-40%) | - |
| delayed-jittered-transport-clusters | UNKNOWN | none on the grid | unchanged (+-40%) | - |
| transport-sse-micro-batch | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| transport-http-poll-micro-batch | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |
| transport-file-tail-micro-batch | MICRO_BATCH | none on the grid | unchanged (+-40%) | - |

## Runtime behaviour change

| fixture | from | to | label committed after change | delay s | events after change |
|---|---|---|---|---|---|
| runtime-stream-to-microbatch | STREAMING | MICRO_BATCH | MICRO_BATCH | 215.0 | 50 |
| runtime-microbatch-to-stream | MICRO_BATCH | STREAMING | STREAMING | 50.0 | 107 |
| runtime-stream-to-idle | STREAMING | UNKNOWN | UNKNOWN | 130.0 | 0 |

Excess label flaps per fixture: mean 1.111, max 8.

| fixture | excess label changes | label changes (time s: from -> to) |
|---|---|---|
| control-micro-batch-10s | 1 | 150s UNKNOWN->STREAMING; 175s STREAMING->MICRO_BATCH |
| control-bounded-body-eof | 2 | 35s UNKNOWN->STREAMING; 80s STREAMING->MICRO_BATCH; 720s MICRO_BATCH->BATCH |
| periodic-flush-15s | 1 | 115s UNKNOWN->STREAMING; 220s STREAMING->MICRO_BATCH |
| periodic-flush-30s-busy | 1 | 100s UNKNOWN->STREAMING; 220s STREAMING->MICRO_BATCH |
| periodic-flush-empty-cycles | 8 | 1715s UNKNOWN->MICRO_BATCH; 1985s MICRO_BATCH->UNKNOWN; 2885s UNKNOWN->MICRO_BATCH; 3185s MICRO_BATCH->UNKNOWN; 3215s UNKNOWN->MICRO_BATCH; 3275s MICRO_BATCH->UNKNOWN; 3365s UNKNOWN->MICRO_BATCH; 3395s MICRO_BATCH->UNKNOWN |
| irregular-trigger-bursts | 2 | 325s UNKNOWN->STREAMING; 665s STREAMING->UNKNOWN |
| irregular-wide-scatter-large-bursts | 2 | 160s UNKNOWN->MICRO_BATCH; 310s MICRO_BATCH->UNKNOWN |
| overlap-zero-gap-redelivery | 1 | 370s UNKNOWN->STREAMING; 555s STREAMING->MICRO_BATCH |
| overlap-mid-cycle-redelivery | 2 | 1100s UNKNOWN->MICRO_BATCH; 1205s MICRO_BATCH->UNKNOWN; 1325s UNKNOWN->MICRO_BATCH |
| stream-stops-dead | 2 | 45s UNKNOWN->STREAMING; 1025s STREAMING->UNKNOWN |
| stream-trailing-silence | 2 | 35s UNKNOWN->STREAMING; 4325s STREAMING->UNKNOWN |
| runtime-microbatch-to-stream | 1 | 130s UNKNOWN->STREAMING; 215s STREAMING->MICRO_BATCH; 1245s MICRO_BATCH->STREAMING |
| delayed-jittered-transport-clusters | 2 | 10s UNKNOWN->STREAMING; 35s STREAMING->UNKNOWN |
| transport-sse-micro-batch | 1 | 250s UNKNOWN->STREAMING; 455s STREAMING->MICRO_BATCH |
| transport-http-poll-micro-batch | 1 | 250s UNKNOWN->STREAMING; 455s STREAMING->MICRO_BATCH |
| transport-file-tail-micro-batch | 1 | 250s UNKNOWN->STREAMING; 455s STREAMING->MICRO_BATCH |

## Every strict failure (0)

None.
