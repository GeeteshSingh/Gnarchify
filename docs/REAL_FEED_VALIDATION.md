# Real-feed validation (V1-09)

This document closes the "synthetic ground truth" gap in the only way a passive
capture allows: it records what actually arrived, labels the observed arrival
pattern with the pre-existing written rule (`docs/DETECTOR_LABELLING_RULE.md`,
version 1), scores those labelled windows with the **frozen** detector
(config hash `b8fb072880a5cc1c`, tick 5 s, confirm 3), and reports agreement
without pretending the labels are an external oracle.

Owner: V1-09. The detector and its config are untouched. The labels were
written and committed before the scoring run; the scoring evidence is
`evidence/real_feed_classification_2026-12-06.md` / `.json`.

## 1. What was captured

| capture | source | transport | how | window length |
|---|---|---|---|---|
| `evidence/captures/wikimedia_sse_*.jsonl` | Wikimedia RecentChanges | SSE | one serial connection per `docs/DATA_SOURCES.md` | 420 s, split into three contiguous 140 s windows |
| `evidence/captures/usgs_geojson_*.jsonl` | USGS earthquakes summary | HTTP poll | one request per 60 s, the feed's declared cache cadence, 24 polls | three 480 s windows (eight poll slots each; one slot lost to a reset) |
| `evidence/captures/usgs_csv_*.jsonl` | USGS earthquakes summary | bounded file | three complete CSV bodies, one per minute | three bounded documents |

Every capture file ships with a sibling `*.manifest.json` carrying the UTC start
and end, duration, HTTP status/headers where relevant, per-poll document
digests, event count, file size and SHA-256. The event records keep only:

- a monotone arrival offset `a` (seconds from the capture start, one clock),
- the wall-clock arrival `w`,
- the public event identity and event time (`eid`, `mid`, `id`, `et`, `t`, `u`),
- a size and a canary flag for Wikimedia.

Wikimedia's personal-data fields (`user`, `comment`, `parsedcomment`) and free
text are not stored. Dropped USGS geometry and `place` are also not stored. The
captures therefore contain public, non-personal data only.

Etiquette: one Wikimedia connection at a time, no reconnection storm; USGS
polled at 60 s, matching its cache header; no request carries a key. The
User-Agent is read from `LIVELLENS_USER_AGENT` at capture time and is not
written into any artefact (it holds a contact address). The capture tool refuses
to run without an approved agent and refuses a placeholder contact.

**Capture-size policy.** When a capture would exceed about 1 MB, commit a derived
arrival trace (the `a`, `can` and public identity fields used here) plus the
manifest digest of the full payload, rather than the raw frames. Raw payloads
stay out of the repository; the digest keeps provenance checkable.

## 2. The rule applied, and what a human can justify

The labelling rule keeps three questions apart: **transport** (how bytes
arrive), **arrival pattern** (what was observed, on one clock), and **workload**
(how work is delivered). Only the arrival pattern may decide the workload. A
human looking at a passive capture can justify exactly these statements:

1. **When arrivals happened.** Gaps, quiet periods, burst starts and periods,
   duty and trailing idleness are measurable from the recorded offsets.
2. **Whether end-of-input was signalled.** A completed HTTP body or a read to
   file EOF is evidence of a bounded unit; silence without EOF is not.
3. **A workload label, or `UNKNOWN`.** The label is the first rule in
   `DETECTOR_LABELLING_RULE.md` §3 whose evidence is present.

A human cannot justify from the same capture:

- **why** the pattern looks that way (producer intent, upstream batching, load,
  failures) — that is producer documentation, a separate field that may explain
  a label but never create one;
- whether a source is **healthy, complete, fresh or lossless** — silence has no
  cause until EOF;
- for a **polled** feed, how much of the observed cadence belongs to the
  provider and how much to the poll interval. A poll at 60 s against a feed
  cached for 60 s must look like 60 s bursts, and that is a property of the
  joint delivery, not proof that USGS produces every 60 s;
- which observation is newer when event timestamps are equal (USGS `updated`),
  or whether a duplicate is a correction or a redelivery;
- anything about other days, geographies, feed versions or load levels.

### 2.1 Wikimedia SSE windows

The observed pattern is a continuous high-rate arrival process with no quiet
interval between clusters. The rule's R1 minima are satisfied (thousands of
arrivals, > 120 s). Under R5 there is no burst-and-quiet structure that
separates work into scheduled units, and the mean gap is far below 10 s, so the
label is **STREAMING**. The same label applies to each contiguous window; no
runtime change is claimed because none is visible at the whole-window scale.

What this does **not** say: that Wikimedia's producer is an event-driven
pipeline (that is producer documentation), that the stream is healthy, or that
nothing was dropped.

### 2.2 USGS GeoJSON poll windows

Each window was planned around eight poll instants 60 s apart, each carrying a
multi-event batch; the first window lost one poll to a TCP reset and therefore
shows seven instants (six complete periods), which is still R1's minimum. The
lost poll is recorded as a delivery gap, not repaired or interpolated. The quiet gap between polls is four orders of magnitude
larger than the gaps inside a poll, the burst period is stable (robust CV well
below 0.35), the median burst carries many events, and duty is far below 0.25.
R1 is satisfied (many arrivals, 480 s, seven complete periods inside each
eight-poll window), so R4 fires: the period (60 s) is at or below 900 s, hence
**MICRO_BATCH**.

This label describes the **delivery we observed**: multi-event units on a
regular one-minute clock. It does not claim that USGS computes a new document
every 60 s; the cache header and the poll interval are transport facts, and the
joint cadence is not separable from a passive capture.

### 2.3 USGS CSV snapshots

Each snapshot is a complete body read to end-of-input. R2 fires: a bounded,
fully read unit is **BATCH**, whatever its internal structure. The document's
arrival span is milliseconds, so this label rests on EOF, not on timing.

**Documented rule ambiguity (not fixed here).** The rule lists R1 (timing
evidence sufficiency) before R2 (bounded-complete). Read literally, R1 would
make a short bounded CSV `UNKNOWN` before R2 is reached, which contradicts R2's
own wording ("this holds whatever the internal structure"). We label these
snapshots `BATCH` on R2's evidence — a complete read — and record the ordering
ambiguity as a finding for rule v2 rather than editing the rule inside this
task.

## 3. What the frozen detector did

The per-window table, the features the detector saw, the confusion matrix and
the disagreements are in `evidence/real_feed_classification_2026-12-06.md`
(JSON beside it). The score reported for every window is the detector's
**uncalibrated heuristic margin**; no calibrator was fitted and none was
applied. The run refuses to start if the config hash is not the frozen one.

### 3.1 Result: 9 of 9 windows agree with the labels

| source | windows | human label | detector | raw score |
|---|---|---|---|---|
| Wikimedia SSE | 3 | STREAMING | STREAMING | 0.109, 0.312, 0.000 |
| USGS GeoJSON poll | 3 | MICRO_BATCH | MICRO_BATCH | 0.500, 0.583, 0.583 |
| USGS CSV bodies | 3 | BATCH | BATCH | 1.000 each |

There is no disagreement to analyse in this run. The honest reading is still
narrow: the rule and the detector share their operational cut-offs, and the
labeler is the same operator as the harness, so this is a **conformance result
on real timing data**, not an accuracy measurement against an independent
oracle. What the run adds over the synthetic rounds is that the inputs are real
arrival clocks, with real jitter, one network reset and a genuine rate rise,
and the frozen implementation still gives the rule's answer.

Two observations matter for how the score is read:

- The Wikimedia window with the highest rate (`wm-sse-w3`, 24,963 arrivals) is
  correct with raw score **0.000**. Its whole-window arithmetic mean gap is
  5.6 ms, while the detector's `mean_gap_s` feature is 26.5 ms over the tail of
  about 1,000 arrivals; the two are different measurements, and the label
  follows the rule rather than either average. The raw score is the minimum of
  the decision margins. For STREAMING the structural margin is
  `clamp01((30 - sep) / 30)`: here `sep = 33.07`, so the stream's clusters are
  **farther apart** than the 30x allowance and that margin clamps to zero.
  `wm-sse-w1` (`sep = 26.72`) scores 0.109 and `wm-sse-w2` (`sep = 20.65`)
  scores 0.312 by the same formula: the margin falls as `sep` approaches 30
  from below and is zero at or above it. A zero score accompanied a correct
  decision and is not a probability.
- `usgs-w1` scores exactly **0.500** because the detector saw six bursts after
  its warm-up merged the first two polls, and `n_bursts / (2 * min_bursts)` is
  then 0.5. The human window had seven poll instants (six periods), which is
  the R1 minimum. The score reflects where the evidence sits at the allowance,
  not a 50% chance of being right.

The detector's final decision and its hysteresis-committed label coincide on
every window; before enough arrivals or periods were present it reported
`UNKNOWN`, which is the rule's R1 behaviour rather than a disagreement.

## 4. What this now supports, and what it does not

**Supports.**

- A recorded, reproducible real-feed validation run exists for both named
  sources, with arrival timestamps, provenance, sizes and digests committed
  under `evidence/captures/`.
- The frozen detector, unchanged, produced a label and a raw score for every
  labelled window. Where the label and the detector agree, the written rule and
  the implementation are consistent on real timing data.
- Disagreements, if any, are published with the features that caused them; no
  disagreement is averaged away.
- The captures contain only public data and the tooling enforces the approved
  agent and the provider cadence.

**Does not support.**

- **No ground truth beyond these labels.** The labels are human judgements from
  the same rule the detector implements, and the rule states the same
  operational cut-offs as the detector (`docs/DETECTOR_EVAL.md` §7). Agreement
  measures conformance to the labels, not accuracy against an independent
  oracle.
- **No calibration.** The raw score is not a probability of being right. No
  held-out real-feed calibration exists, and fitting on these same windows
  would not be calibration.
- **No producer claim for the polled feed.** The USGS window label is a joint
  product of provider cadence and our 60 s poll; a passive capture cannot
  separate them.
- **No generalisation claim.** These are bounded windows on one day: one
  Wikimedia stream at its ordinary rate, one USGS hour-feed, one CSV shape.
  They say nothing about a different day, a burst of breaking news, a rate
  limit, a provider outage, or a changed schema.
- **No pipeline claim.** The validated path is arrival timestamps → detector.
  This does not re-verify Bronze/Silver/Gold delivery, at-least-once behaviour,
  or end-to-end loss, and it does not touch connections or offsets.

## 5. Reproduce

```
LIVELLENS_USER_AGENT='LiveLens/0.1 (+https://…; contact)' \
  python3 scripts/capture_real_feeds.py wikimedia --seconds 420 --out evidence/captures
LIVELLENS_USER_AGENT='…' python3 scripts/capture_real_feeds.py usgs --polls 24 --interval 60 --out evidence/captures
LIVELLENS_USER_AGENT='…' python3 scripts/capture_real_feeds.py usgs-csv --snapshots 3 --interval 60 --out evidence/captures

python3 scripts/describe_capture.py evidence/captures/<file>.jsonl --start 0 --end 130
python3 scripts/evaluate_real_feeds.py --date 2026-12-06
python3 -m unittest tests.test_real_feed_validation -v
```

Captures are point-in-time. Re-running the capture command produces new files
with new timestamps; it does not rewrite the evidence above.
