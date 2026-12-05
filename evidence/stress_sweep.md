# Stress sweep (exploration only) | config `b8fb072880a5cc1c` | 8 seeds per cell

## period jitter (period 10s, 50 ev/batch)

| jitter | committed labels at end |
|---|---|
| 0.0 | MICRO_BATCH:8 |
| 0.1 | MICRO_BATCH:8 |
| 0.2 | MICRO_BATCH:8 |
| 0.3 | MICRO_BATCH:8 |
| 0.4 | MICRO_BATCH:8 |
| 0.6 | UNKNOWN:5, MICRO_BATCH:3 |
| 0.9 | UNKNOWN:6, MICRO_BATCH:2 |

## events per batch (period 10s)

| size | committed labels at end |
|---|---|
| 2 | UNKNOWN:8 |
| 3 | MICRO_BATCH:8 |
| 5 | MICRO_BATCH:8 |
| 10 | MICRO_BATCH:8 |
| 50 | MICRO_BATCH:8 |

## batch spread as fraction of period (duty ~ spread/period)

| spread/period | committed labels at end |
|---|---|
| 0.01 | MICRO_BATCH:8 |
| 0.05 | MICRO_BATCH:8 |
| 0.1 | MICRO_BATCH:8 |
| 0.25 | STREAMING:7, MICRO_BATCH:1 |
| 0.5 | STREAMING:8 |
| 0.8 | STREAMING:8 |

## rate-modulated stream: high/low rate ratio

| ratio | committed labels at end |
|---|---|
| 4 | STREAMING:8 |
| 8 | STREAMING:8 |
| 16 | STREAMING:8 |
| 32 | STREAMING:8 |
| 64 | STREAMING:6, UNKNOWN:2 |
| 128 | STREAMING:6, UNKNOWN:2 |

## sparse Poisson stream: rate (events/s); mean gap = 1/rate

| rate | committed labels at end |
|---|---|
| 0.02 | UNKNOWN:8 |
| 0.05 | UNKNOWN:8 |
| 0.1 | STREAMING:4, UNKNOWN:4 |
| 0.2 | STREAMING:8 |
| 0.5 | STREAMING:8 |

## batch period vs 900s micro/batch cutoff (definitional boundary)

| period s | committed labels at end |
|---|---|
| 300 | MICRO_BATCH:8 |
| 600 | MICRO_BATCH:8 |
| 900 | BATCH:5, MICRO_BATCH:3 |
| 1200 | BATCH:8 |
| 1800 | BATCH:8 |

## missed batches (period 10s, 50 ev/batch)

| fraction missed | committed labels at end |
|---|---|
| 0.0 | MICRO_BATCH:8 |
| 0.1 | MICRO_BATCH:8 |
| 0.25 | MICRO_BATCH:8 |
| 0.4 | MICRO_BATCH:6, UNKNOWN:2 |
| 0.6 | UNKNOWN:5, MICRO_BATCH:3 |

