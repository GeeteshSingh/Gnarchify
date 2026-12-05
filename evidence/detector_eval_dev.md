# Detector evaluation: dev

- Generated (UTC): 2026-12-05T17:52:53+00:00
- Config hash: `b8fb072880a5cc1c` (tick 5.0s, confirm_ticks 3)
- Calibrator applied: isotonic (in-sample on dev)
- Host: Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39 | Python 3.12.3 | CPUs 1
- Traces: 78 | scored samples: 82 | events replayed: 182614
- Ground truth: synthetic, by construction (see fixtures.py). Not a claim about real feeds.

**Strict accuracy 1.000** (committed label == expected) | **lenient accuracy 1.000** (committed label in acceptable set)

## Confusion matrix (rows expected, columns predicted)

| expected \ predicted | STREAMING | MICRO_BATCH | BATCH | UNKNOWN |
|---|---|---|---|---|
| **STREAMING** | 30 | 0 | 0 | 0 |
| **MICRO_BATCH** | 0 | 24 | 0 | 0 |
| **BATCH** | 0 | 0 | 8 | 0 |
| **UNKNOWN** | 0 | 0 | 0 | 20 |

## Per-class precision / recall

| class | precision | recall | F1 | support |
|---|---|---|---|---|
| STREAMING | 1.000 | 1.000 | 1.000 | 30 |
| MICRO_BATCH | 1.000 | 1.000 | 1.000 | 24 |
| BATCH | 1.000 | 1.000 | 1.000 | 8 |
| UNKNOWN | 1.000 | 1.000 | 1.000 | 20 |

## By category

| category | n | strict ok | lenient ok | wrong outputs |
|---|---|---|---|---|
| ambiguous_slow_regular | 2 | 2 | 2 | - |
| batch_scheduled | 4 | 4 | 4 | - |
| finite_file_eof | 4 | 4 | 4 | - |
| growing_file_chunks | 4 | 4 | 4 | - |
| growing_file_stream | 2 | 2 | 2 | - |
| idle_stream | 4 | 4 | 4 | - |
| irregular_bursts | 4 | 4 | 4 | - |
| irregular_polling | 6 | 6 | 6 | - |
| micro_batch | 16 | 16 | 16 | - |
| runtime_change | 8 | 8 | 8 | - |
| stream_bursty | 6 | 6 | 6 | - |
| stream_delayed_arrival | 4 | 4 | 4 | - |
| stream_poisson | 10 | 10 | 10 | - |
| stream_regular | 4 | 4 | 4 | - |
| too_few_events | 4 | 4 | 4 | - |

## Classification latency (data time until the correct label is committed and stays)

| class | n | median s | p90 s | max s | median events | p90 events |
|---|---|---|---|---|---|---|
| STREAMING | 26 | 15.0 | 29.2 | 34.6 | 166 | 458 |
| MICRO_BATCH | 20 | 73.1 | 314.6 | 371.0 | 404 | 822 |
| BATCH | 8 | 4503.4 | 17575.6 | 18089.1 | 1180 | 5000 |

Excess label flaps per trace: mean 0.308, max 4

## Runtime behaviour change

| trace | from | to | delay s | events after change |
|---|---|---|---|---|
| change_stream_to_micro_s1075 | STREAMING | MICRO_BATCH | 65.0 | 568 |
| change_stream_to_micro_s1076 | STREAMING | MICRO_BATCH | 60.0 | 598 |
| change_micro_to_stream_s1077 | MICRO_BATCH | STREAMING | 65.0 | 713 |
| change_micro_to_stream_s1078 | MICRO_BATCH | STREAMING | 70.0 | 722 |

## Confidence calibration (ECE, 10 equal-width bins)

- ECE raw confidence: 0.285
- ECE after isotonic calibration (fitted on dev): 0.000

| bin | n | mean conf (raw) | accuracy |
|---|---|---|---|
| 0.0-0.1 | 5 | 0.032 | 1.000 |
| 0.1-0.2 | 1 | 0.172 | 1.000 |
| 0.2-0.3 | 2 | 0.233 | 1.000 |
| 0.5-0.6 | 20 | 0.500 | 1.000 |
| 0.6-0.7 | 4 | 0.667 | 1.000 |
| 0.7-0.8 | 2 | 0.736 | 1.000 |
| 0.8-0.9 | 24 | 0.833 | 1.000 |
| 0.9-1.0 | 24 | 0.986 | 1.000 |

## Strict failures (0)

None.
