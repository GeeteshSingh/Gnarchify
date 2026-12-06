# Real-feed classification — 2026-12-06

Frozen detector `b8fb072880a5cc1c` (tick 5 s, confirm 3), uncalibrated score, no calibrator fitted. Labels are in `tests/fixtures/real/real_feed_labels_2026-12-06.json` and were committed before this run.

> A real capture is evidence that the pipeline saw these arrival timestamps. It is not a source of independent ground truth: the labels below are human judgements from the same written rule, and the rule shares its cut-offs with the detector. See `docs/REAL_FEED_VALIDATION.md` §4.

## Captures

| capture | source | transport | start (UTC) | duration s | events | size B | sha256 |
|---|---|---|---|---|---|---|---|
| `evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl` | wikimedia.recentchange | SSE | 2026-12-06T05:02:43.125Z | 421.3 | 33922 | 7323316 | `a8562d88c22be20e…` |
| `evidence/captures/usgs_geojson_2026-12-06T043942Z.jsonl` | usgs.earthquake.summary | HTTP_POLL | 2026-12-06T04:39:42.056Z | 1380.8 | 250 | 27890 | `5e9e1e7f94c045ca…` |
| `evidence/captures/usgs_csv_2026-12-06T040601Z.jsonl` | usgs.earthquake.summary.csv | FILE_STATIC | 2026-12-06T04:06:01.272Z | 121.3 | 20 | 2958 | `a6f0d06579163ec1…` |

Digest check against both the label file and the capture manifest: all match.

Capture notes:

- `evidence/captures/wikimedia_sse_2026-12-06T050243Z.jsonl`: No canary events were present in this capture (manifest canary count 0); the evaluator filters any that appear, matching the adapter's drop-and-count rule.
- `evidence/captures/usgs_geojson_2026-12-06T043942Z.jsonl`: One poll (index 2, t=120 s) failed with a connection reset; every other poll is 60.0 s after its predecessor. The missed poll is a real delivery gap and is recorded, not repaired.
- `evidence/captures/usgs_csv_2026-12-06T040601Z.jsonl`: Three complete CSV bodies, one per minute, each read to end-of-input. Snapshot 0 rows start at a~0.52, snapshot 1 at a~60.68, snapshot 2 at a~121.26; the third bounded window therefore starts at 121.0 s.

## Per-window result

| window | source | window s | arrivals | human label | detector (committed) | decision | raw score | reason | agree |
|---|---|---|---|---|---|---|---|---|---|
| wm-sse-w1 | wikimedia.recentchange.sse | 140 | 4595 | **STREAMING** | STREAMING | STREAMING | 0.109 | continuous_arrivals | yes |
| wm-sse-w2 | wikimedia.recentchange.sse | 140 | 4364 | **STREAMING** | STREAMING | STREAMING | 0.312 | continuous_arrivals | yes |
| wm-sse-w3 | wikimedia.recentchange.sse | 140 | 24963 | **STREAMING** | STREAMING | STREAMING | 0.000 | continuous_arrivals | yes |
| usgs-w1 | usgs.earthquake.summary.geojson | 480 | 74 | **MICRO_BATCH** | MICRO_BATCH | MICRO_BATCH | 0.500 | periodic_bursts | yes |
| usgs-w2 | usgs.earthquake.summary.geojson | 480 | 81 | **MICRO_BATCH** | MICRO_BATCH | MICRO_BATCH | 0.583 | periodic_bursts | yes |
| usgs-w3 | usgs.earthquake.summary.geojson | 480 | 95 | **MICRO_BATCH** | MICRO_BATCH | MICRO_BATCH | 0.583 | periodic_bursts | yes |
| usgs-csv-s1 | usgs.earthquake.summary.csv | 1 | 7 | **BATCH** | BATCH | BATCH | 1.000 | bounded_complete | yes |
| usgs-csv-s2 | usgs.earthquake.summary.csv | 1 | 6 | **BATCH** | BATCH | BATCH | 1.000 | bounded_complete | yes |
| usgs-csv-s3 | usgs.earthquake.summary.csv | 1 | 7 | **BATCH** | BATCH | BATCH | 1.000 | bounded_complete | yes |

## Features the detector saw

| window | events | bursts | burst sz | period s | CV | sep x | duty | mean gap s | idle s | scale s |
|---|---|---|---|---|---|---|---|---|---|---|
| wm-sse-w1 | 4595.000 | 10.000 | 131.000 | 4.433 | 1.103 | 26.720 | 0.902 | 0.033 | 0.009 | 0.016 |
| wm-sse-w2 | 4364.000 | 10.000 | 157.000 | 4.481 | 0.646 | 20.650 | 0.947 | 0.035 | 0.057 | 0.019 |
| wm-sse-w3 | 24963.000 | 10.000 | 58.000 | 1.338 | 0.603 | 33.067 | 0.917 | 0.027 | 0.005 | 0.013 |
| usgs-w1 | 74.000 | 6.000 | 11.000 | 60.019 | 0.001 | 60018.600 | 0.125 | 5.754 | 59.413 | 0.001 |
| usgs-w2 | 81.000 | 7.000 | 10.000 | 60.116 | 0.006 | 59993.742 | 0.125 | 5.251 | 59.379 | 0.001 |
| usgs-w3 | 95.000 | 7.000 | 12.000 | 60.070 | 0.001 | 60024.005 | 0.125 | 4.469 | 59.234 | 0.001 |
| usgs-csv-s1 | 7.000 | 1.000 | 7.000 | n/a | n/a | n/a | 0.001 | 0.000 | 0.478 | n/a |
| usgs-csv-s2 | 6.000 | 1.000 | 6.000 | n/a | n/a | n/a | 0.001 | 0.000 | 0.319 | n/a |
| usgs-csv-s3 | 7.000 | 1.000 | 7.000 | n/a | n/a | n/a | 0.001 | 0.000 | 0.738 | n/a |

## Confusion

| expected \ got | STREAMING | MICRO_BATCH | BATCH | UNKNOWN | total |
|---|---|---|---|---|---|
| STREAMING | 3 | 0 | 0 | 0 | 3 |
| MICRO_BATCH | 0 | 3 | 0 | 0 | 3 |
| BATCH | 0 | 0 | 3 | 0 | 3 |
| UNKNOWN | 0 | 0 | 0 | 0 | 0 |

Strict agreement: **1.000** (9/9); lenient: 1.000. These count agreement with *my* labels, not accuracy against independent ground truth.

## Disagreements

None.

## What this run supports

- The frozen detector, unchanged and with the frozen config hash, produced a label and an uncalibrated score for every labelled window of real Wikimedia and USGS traffic.
- Where labels and detector agree, the written rule and the implementation agree on real timing data; that is a consistency result, not an accuracy claim.
- Where they disagree, the disagreement is recorded with the features that caused it rather than smoothed away.

## What it does not support

- No independent ground truth: the labels are human judgements under the same rule and the same cut-offs.
- No calibration: the raw score remains an uncalibrated heuristic margin, not a probability.
- No claim about a source's producer from a polled capture: the observed cadence is a joint product of the provider's update cadence and our poll interval.
- No claim about other days, geographies, load levels or feed versions; these are bounded windows on one day.

## Reproduce

```
python3 scripts/evaluate_real_feeds.py --date 2026-12-06
python3 -m unittest tests.test_real_feed_validation -v
```
