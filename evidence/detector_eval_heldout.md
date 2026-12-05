# Detector evaluation: heldout

- Generated (UTC): 2026-12-05T17:53:29+00:00
- Config hash: `b8fb072880a5cc1c` (tick 5.0s, confirm_ticks 3)
- Calibrator applied: isotonic fitted on dev
- Host: Linux-6.18.44-fc-v1252-x86_64-with-glibc2.39 | Python 3.12.3 | CPUs 1
- Traces: 100 | scored samples: 104 | events replayed: 419730
- Ground truth: synthetic, by construction (see fixtures.py). Not a claim about real feeds.

**Strict accuracy 1.000** (committed label == expected) | **lenient accuracy 1.000** (committed label in acceptable set)

## Confusion matrix (rows expected, columns predicted)

| expected \ predicted | STREAMING | MICRO_BATCH | BATCH | UNKNOWN |
|---|---|---|---|---|
| **STREAMING** | 32 | 0 | 0 | 0 |
| **MICRO_BATCH** | 0 | 40 | 0 | 0 |
| **BATCH** | 0 | 0 | 12 | 0 |
| **UNKNOWN** | 0 | 0 | 0 | 20 |

## Per-class precision / recall

| class | precision | recall | F1 | support |
|---|---|---|---|---|
| STREAMING | 1.000 | 1.000 | 1.000 | 32 |
| MICRO_BATCH | 1.000 | 1.000 | 1.000 | 40 |
| BATCH | 1.000 | 1.000 | 1.000 | 12 |
| UNKNOWN | 1.000 | 1.000 | 1.000 | 20 |

## By category

| category | n | strict ok | lenient ok | wrong outputs |
|---|---|---|---|---|
| ambiguous_slow_regular | 2 | 2 | 2 | - |
| batch_scheduled | 8 | 8 | 8 | - |
| finite_file_eof | 4 | 4 | 4 | - |
| growing_file_chunks | 6 | 6 | 6 | - |
| growing_file_stream | 2 | 2 | 2 | - |
| idle_stream | 4 | 4 | 4 | - |
| irregular_bursts | 4 | 4 | 4 | - |
| irregular_polling | 6 | 6 | 6 | - |
| micro_batch | 30 | 30 | 30 | - |
| runtime_change | 8 | 8 | 8 | - |
| stream_bursty | 6 | 6 | 6 | - |
| stream_delayed_arrival | 4 | 4 | 4 | - |
| stream_poisson | 12 | 12 | 12 | - |
| stream_regular | 4 | 4 | 4 | - |
| too_few_events | 4 | 4 | 4 | - |

## Classification latency (data time until the correct label is committed and stays)

| class | n | median s | p90 s | max s | median events | p90 events |
|---|---|---|---|---|---|---|
| STREAMING | 28 | 19.4 | 424.5 | 544.5 | 293 | 3646 |
| MICRO_BATCH | 36 | 168.7 | 1535.9 | 2585.3 | 308 | 2809 |
| BATCH | 12 | 11765.9 | 36309.1 | 36395.7 | 2888 | 20000 |

Excess label flaps per trace: mean 0.390, max 6

## Runtime behaviour change

| trace | from | to | delay s | events after change |
|---|---|---|---|---|
| change_stream_to_micro_s900097 | STREAMING | MICRO_BATCH | 115.0 | 1196 |
| change_stream_to_micro_s900098 | STREAMING | MICRO_BATCH | 115.0 | 1128 |
| change_micro_to_stream_s900099 | MICRO_BATCH | STREAMING | 130.0 | 760 |
| change_micro_to_stream_s900100 | MICRO_BATCH | STREAMING | 115.0 | 615 |

## Confidence calibration (ECE, 10 equal-width bins)

- ECE raw confidence: 0.316
- ECE after isotonic calibration (fitted on dev): 0.000

| bin | n | mean conf (raw) | accuracy |
|---|---|---|---|
| 0.0-0.1 | 8 | 0.017 | 1.000 |
| 0.1-0.2 | 1 | 0.144 | 1.000 |
| 0.3-0.4 | 1 | 0.343 | 1.000 |
| 0.5-0.6 | 23 | 0.508 | 1.000 |
| 0.6-0.7 | 20 | 0.660 | 1.000 |
| 0.7-0.8 | 6 | 0.745 | 1.000 |
| 0.8-0.9 | 22 | 0.838 | 1.000 |
| 0.9-1.0 | 23 | 0.986 | 1.000 |

## Strict failures (0)

None.
