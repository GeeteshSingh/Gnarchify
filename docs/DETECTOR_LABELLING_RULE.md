# Detector labelling rule

How a human decides what a source is doing, from an **observed arrival pattern**.
This document is the ground-truth definition for adversarial fixtures and for
real-feed validation (V1-09). It is written before any fixture, and fixtures cite
it by section.

Version 1, 2026-12-06. Owner: GNAR-5. Changes need a new version and a new fixture
round; old fixture files keep the version they were authored against.

## 1. Three things that are never the same thing

The product must never conflate these. Each has its own evidence, its own label
vocabulary, and its own module.

| Question | Name | Evidence it may use | Answers it must never be asked |
|---|---|---|---|
| How do bytes reach us? | **transport** | HTTP headers, connection lifetime, poll interval, file growth on disk | anything about cadence of the *producer*'s work |
| What did we *observe* arriving, in time? | **arrival pattern** | ingest arrival timestamps (one clock, monotone), end-of-input flag | why it looks that way |
| How is work delivered? | **workload** | the arrival pattern, nothing else | transport, source identity, payload, vendor documentation |

Rules that follow, and that this document enforces:

- A workload label is decided from the arrival pattern alone. Transport is recorded
  separately (`SSE`, `HTTP_POLL`, `FILE_TAIL`, …) and is not evidence for a workload.
  The same arrival pattern delivered three different ways has one label.
- Producer documentation ("this feed is a Kafka connect sink on a 60 s commit") is
  **producer intent**, a fourth, separate field. It can never turn a pattern that
  contradicts it into a different label. It may only be cited to *explain* a label
  the pattern already supports.
- Event time is not arrival time. A pattern is measured on arrival timestamps; late
  or out-of-order *event* timestamps do not change the pattern, late *delivery* does.
- The workload label does not say the source is healthy, fast, or useful. It says how
  work is delivered over the window that was observed.

## 2. Vocabulary for the observed arrival pattern

Measured only from arrival timestamps over the observation window `[t0, T]`:

- **gap** — difference between consecutive arrival timestamps; `gap = 0` for events
  delivered in the same instant (also for a redelivered copy).
- **burst** — a maximal run of arrivals whose internal gaps are small compared with
  the gaps that separate them from neighbouring runs. The human test: the quiet gap
  before and after the run is at least an order of magnitude larger than the gaps
  inside it. Do not invent a threshold number; use the ratio you can see in the data.
- **burst start period** — the interval between the first arrival of consecutive bursts.
- **period spread** — how much that period varies: median-absolute-deviation over
  median, i.e. a robust coefficient of variation. A schedule looks like `<= ~0.35`;
  "roughly every hour, sometimes three" does not.
- **duty** — fraction of the observed span spent inside bursts. A schedule that fires
  for 2 s every 60 s has duty ≈ 0.03; a stream whose rate rises and falls has duty
  towards 1 because there is no quiet time between bursts.
- **overlap / redelivery** — a burst arriving while the previous burst's window is
  still open, or the same content arriving twice. Both show up as an unusually large
  burst, a zero gap, or a shortened period. Count them; do not average them away.
- **idleness** — the trailing quiet time at `T` after the last arrival.
- **end-of-input** — the source signalled that it is bounded and fully read. Without
  that signal, silence is silence, not completion.

## 3. The decision procedure

Apply in order. The first rule that fires gives the label. Every rule names the
evidence it needs; a rule whose evidence is absent does not fire.

**R1 — Evidence sufficiency.** The label is `UNKNOWN` unless *all* of:
at least 40 arrivals, a window of at least 120 s, and — for any claim of a schedule —
at least 6 complete burst periods visible inside the window. Fewer than that cannot
separate "a schedule" from "something that happened twice".

**R2 — Bounded and complete.** The source signalled end-of-input and every byte was
read → `BATCH`. This holds whatever the internal structure, because the unit of work
was delivered as a finite body. If events arrived spread over minutes before that
signal, the answer is still `BATCH`; a finite read is not a stream.

**R3 — Idle.** No arrival in the last `max(120 s, 5 × burst period)` and no
end-of-input → `UNKNOWN`. A stopped stream and a paused schedule are indistinguishable
from the arrival pattern alone, and guessing between them is how a system starts
reporting a source as healthy when it has died.

**R4 — Scheduled burst structure.** All of: ≥ 6 bursts (R1), burst start period
robust CV ≤ 0.35, median burst size ≥ 2, the quiet gap between bursts at least an
order of magnitude larger than the gaps inside them, and duty ≤ 0.25.
Then `MICRO_BATCH` if the median period ≤ 900 s, else `BATCH`.

**R5 — Event-driven, no schedule.** No burst-and-quiet structure at all (either no
bursts, or the quiet gaps are not larger than the internal gaps), and mean gap ≤ 10 s →
`STREAMING`. Rate modulation, diurnal swings and bursty traffic with no quiet time are
all `STREAMING`: the producer is reacting to events, not to a clock.

**R6 — Everything else → `UNKNOWN`**, with the specific reason from section 5.
`UNKNOWN` is the honest answer whenever the observed pattern is compatible with more
than one workload and the window cannot separate them. It is a result, not a failure.

## 4. The cases this round was built to test, and what each really is

**Periodic but event-driven.** A scheduled flush (say every 30 s) whose *contents*
arrive on source events: each flush carries however many events the source produced
in that window.
- If every flush carries ≥ 2 events and the cadence is stable → R4 fires:
  `MICRO_BATCH`. The payload's variability is a property of the content, not of
  delivery; the consumer still receives multi-event units on a clock.
- If a material share of flushes carry nothing (the quiet gap becomes several periods
  long) or a flush's contents trickle over most of the period so there is no quiet time
  and duty climbs → R4's structure is gone: `STREAMING` (R5, if gaps are small) or
  `UNKNOWN` (R6). The honest answer to "is this a schedule or a stream" is then
  "the pattern does not show a schedule", and the label says only that.

**Irregular micro-batches.** Bursts of ≥ 2 with quiet gaps, but the period scatters
(CV > 0.35) so no schedule is visible. → `UNKNOWN` (R6). A burst structure without a
regular period is also what a human-paced producer looks like, and timing alone cannot
tell those apart. `MICRO_BATCH` would be a guess.

**Overlapping / redelivered batches.** A batch is redelivered while the next is in
flight: the observable effect is a longer burst, a zero gap, or a period that shrinks
by one delivery. The schedule is still visible after redelivery is accounted for →
R4 label, unchanged. If redelivery fills the quiet gaps so the pattern becomes
continuous, that is what was observed: R5.
Rule: **label the delivery behaviour observed, not the delivery behaviour intended.**
Redelivery is at-least-once reality, not detector error, and must not be relabelled
to excuse it.

**Sparse and idle streams.** A stream slower than about one event per 10 s has a mean
gap > 10 s, so R5 cannot fire: `UNKNOWN` (R6). Likewise a stream that stops.
A sparse feed is not "almost STREAMING"; timing-alone classification cannot separate
it from a slow poll or a stuttering job.

**Runtime behaviour change mid-window.** Label the window *before* the change by the
rules above, and the window *after* it by the same rules. The evidence records
`change_at`, the label before, and the label after. A source that goes stream →
periodic is `STREAMING` then `MICRO_BATCH`; → idle is `UNKNOWN` (R3). Do not average
across the change and do not label the whole window by its majority; that is how a
detector is let off a missed transition.

**Duplicates and delayed events.** Duplicates are real arrivals: they count, and they
compress gaps. Delayed delivery shifts arrivals later; it does not move the events
earlier. Both change the observed pattern and therefore may change the label — the
label is about what arrived, when. If delay bursts a stream into clusters, the honest
label is the one the observed clusters support (`UNKNOWN` under R6 or `MICRO_BATCH`
under R4 only if a schedule is actually visible).

**Same pattern, different transport.** One arrival pattern, delivered by SSE, by HTTP
poll and by file tail, is one label. If the three labels differ, the classifier is
reading transport and the difference is a defect, not a finding.

## 5. Reasons, and how to spend them

Every `UNKNOWN` records why: insufficient evidence, idle, irregular bursts, burst
structure unconfirmed, or sparse/slow. "Insufficient evidence" is not a distinct
outcome from "I could not tell", and a report that quotes a bare accuracy figure
aggregates away the only useful part of the answer. Report `UNKNOWN` rate per category.

**Lenient labels.** A fixture may record alternatives where this rule genuinely says
two labels are equally supported by the window (it is written to allow exactly one:
section 4 notes where overlap or trickle makes the pattern ambiguous, and even there
it prefers one). An alternative is a documented ambiguity, never an excuse for a wrong
label. Strict label is what the accuracy figure counts; lenient is reported beside it.

**Confidence.** The detector's score is an **uncalibrated heuristic margin**, not a
probability of being right. It is reported as such. Fitting a calibrator on the same
results and quoting the new error is not calibration.

## 6. What this rule cannot decide

- A single-event delivery on a regular period is, by timing alone, a slow stream.
- Told nothing about the producer, "bursts every 3 s" and "a bursty rate" are the same
  observations when the duty is high.
- Silence has no cause: idle, dead, capped or finished all look alike until EOF.
- A schedule with fewer than 6 visible periods cannot be confirmed inside the window;
  long-period `BATCH` needs hours of observation or an explicit EOF.
- Nothing here says anything about transport, correctness, loss or freshness.

## 7. Authorship and independence

Fixtures that test this rule must be authored by someone other than the detector's
author, working from this document, the fixture format in Appendix A, and realism
constraints — not from the detector source, its thresholds, or its evaluation results.
If that separation is not achieved, the evidence says "single-agent fixture authorship"
in those words, and no independent review is claimed.

## Appendix A — fixture file format

One JSON file per round, UTF-8, no comments:

```json
{
  "schema": "livelens.adversarial.fixtures/1",
  "rule_version": "1",
  "rule_sha256": "<sha256 of this document at authoring time>",
  "author": "<who authored the fixtures>",
  "producer": {"script": "<generator file name>", "sha256": "<sha256 of generator>"},
  "fixtures": [
    {
      "id": "unique-kebab-case-id",
      "category": "one of the category names below",
      "label": "STREAMING | MICRO_BATCH | BATCH | UNKNOWN",
      "lenient": ["..."],
      "arrivals": [0.0, 0.4, "... non-decreasing, seconds from window start"],
      "eval_time": 1800.0,
      "eof": false,
      "change_at": null,
      "label_after": null,
      "transport_hint": "sse | http_poll | file_tail | csv_file | none",
      "mechanism": "one or two sentences: how the work was produced and delivered",
      "rule_basis": "which rule fired and the numbers behind it",
      "note": "why this label and not its neighbour"
    }
  ]
}
```

Requirements on the data:

- `arrivals` strictly non-decreasing, all `<= eval_time`, at least 1 element.
- `change_at` and `label_after` are set together, or both null. Before the change the
  fixture's `label` applies; after it, `label_after`.
- `eof: true` requires the arrival list to be the complete bounded body.
- `transport_hint` is recorded for the record and for the transport-invariance check.
  It is never an input to classification.
- Categories: `periodic_event_driven`, `irregular_micro_batches`, `overlapping_batches`,
  `sparse_and_idle`, `runtime_change`, `duplicate_and_delayed`, `transport_variants`,
  `control` (plain patterns the rule labels confidently; these show the suite is not
  rigged so that everything is UNKNOWN).
- Realism: periods 5 s to 7200 s, burst sizes 1 to 2000, mean rates 0.02 to 200 events/s,
  windows 10 min to 3 h. No fixture may turn on rounding or on a single coincident
  timestamp; if a label depends on one event, it is not a fixture, it is a coin flip.
- Every fixture carries the numbers that justify its label in `rule_basis`. A label
  without a rule section cited is not a label.
