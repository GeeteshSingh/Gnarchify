# NOTES — adversarial arrival fixtures (independent authorship)

Round: `livelens.adversarial.fixtures/1`, rule version 1.
Rule document: `RULE.md` in this directory, sha256
`a599914efc48b41dd64247c8a2b3c399d56aef66be757735f66667a529fecdca`.

## Isolation

I authored every fixture from `RULE.md` alone. I did **not** read the classifier's
implementation, its thresholds, its config hash or any earlier evaluation result.
The repository is not present in this workspace and I did not look for it: the only
paths I opened were `~/.capy/work/adversarial-author/RULE.md` and files I wrote
myself in that same directory. No fixture was chosen to hit a number I had seen
elsewhere; each label is the output of the rule in `RULE.md` applied to the arrival
array in the fixture.

`adversarial_generate.py` reads no file except itself (it hashes its own bytes for
`producer.sha256`) and re-reads only its own output. The rule hash it records is a
constant in the source, not a runtime read of `RULE.md`.

## How to reproduce

    cd ~/.capy/work/adversarial-author
    python3 adversarial_generate.py          # writes the JSON, then runs the full check
    python3 adversarial_generate.py --check  # validates the existing JSON only

Python 3.12.3, standard library only. Generation is deterministic: an own splitmix64
PRNG, a fixed seed per fixture, fixtures emitted in a fixed order, every timestamp
rounded to 6 decimals, `json.dumps(indent=2)`. Two consecutive generations are
byte-identical (the script asserts this on every run: 765049 bytes) and the reported
sha256 below is reproduced exactly.

## How the labels were decided

Two passes, and they had to agree before the file was written:

1. **By hand, from the rule.** For each pattern I asked the section 3 questions in
   order: R1 evidence floors, R2 bounded read, R3 trailing silence, R4 the five
   schedule tests, R5 no quiet time with a mean gap under 10 s, otherwise R6.
2. **By a rule engine inside the generator** that is written from sections 2 and 3
   only and recomputed from the emitted `arrivals` array: burst segmentation by the
   largest order-of-magnitude jump in the sorted positive gaps (requiring both
   clusters to hold at least 15 % / 4 gaps, ratio >= 8), then burst-start period,
   MAD/median robust CV, median burst size, quiet/internal gap ratio, duty and idle.

`finalise()` aborts generation if the engine's label differs from the label I
authored, so no fixture in this file carries a label its own numbers do not support.
`rule_basis` is generated from those measured numbers, not typed from memory.

Thresholds taken from the rule, not invented: 40 arrivals, 120 s window, 6 burst
periods, robust CV <= 0.35, median burst size >= 2, quiet gap >= 10x internal gap,
duty <= 0.25, mean gap <= 10 s, median period <= 900 s for `MICRO_BATCH`, idle cut
`max(120 s, 5 x burst period)`.

## Suite at a glance

| | |
|---|---|
| fixtures | 27 |
| categories | 8 (control 4, periodic_event_driven 5, irregular_micro_batches 3, overlapping_batches 3, sparse_and_idle 4, runtime_change 3, duplicate_and_delayed 2, transport_variants 3) |
| STREAMING | 7 |
| MICRO_BATCH | 10 |
| BATCH | 1 |
| UNKNOWN | 9 (33 %) — irregular bursts 5, idle 2, sparse/slow 2 |
| eof fixtures | 1 (`control-bounded-body-eof`) |
| runtime_change fixtures | 3, each with `change_at` and `label_after` |
| lenient alternatives | none recorded: no window in this round supports two labels equally. The mono-label rule of section 5 is applied strictly. |

Robustness: the check drops each of four single arrivals (first, one-third, middle,
last) from every fixture and re-derives the label — 108 perturbations, 0 label
changes. No fixture turns on rounding, on `gap == 0` at the boundary, or on one
coincident timestamp. Where a threshold is close enough to matter, the margin is
stated below; no margin is under ~30 % of the threshold.

## Fixtures

Notation: `T` = `eval_time`, `n` = arrivals, "CV" = burst-start period
MAD/median (robust CV), "sep" = median quiet gap / median internal gap.

### control (4)

**control-poisson-stream** — STREAMING (R5). Real scenario: an SSE feed forwarding an
exponential-arrival producer at ~1 event/s. Numbers: n=1749 over 1800 s, mean gap
1.028 s, and the largest adjacent jump in the sorted positive gaps is 1.07x, far
under the order-of-magnitude test, so there is no burst structure at all. R5 is the
only rule that can fire.

**control-regular-stream** — STREAMING (R5). A 1 Hz single-event heartbeat. n=1800,
mean gap exactly 1.000 s, all gaps equal so there is no burst at all. R4 dies on
"median burst size >= 2" before any threshold question arises.

**control-micro-batch-10s** — MICRO_BATCH (R4). A consumer polling every 10 s,
three events per poll. n=537, 179 bursts, median period 10.0 s, CV 0.003, median
size 3, sep 137x, duty 0.015. All five R4 tests clear with wide margins.

**control-bounded-body-eof** — BATCH (R2). A bounded 1000-record export fully read in
chunks over 750 s, `eof=true`. n=1002. The reader's chunking gives 63 internal bursts
on a ~11.7 s pseudo-period (CV 0.080) which *would* score MICRO_BATCH under R4 —
R2 sits ahead of it, so the label is BATCH. This fixture is the precedence test.

### periodic_event_driven (5)

**periodic-flush-15s** — MICRO_BATCH (R4). A sink flushing every 15 s, carrying the
3–8 source events produced in that window. n=667, 120 bursts, period 15.0 s, CV
0.006, size 6, sep 169x, duty 0.026.

**periodic-flush-30s-busy** — MICRO_BATCH (R4). The same drain at a 30 s commit on a
busy topic, 8–20 events per commit. n=861, 59 bursts, period 30.0 s, CV 0.003, size
15, sep 169x, duty 0.071 (the largest duty in the suite that still clears R4, 3.5x
under the 0.25 ceiling).

**periodic-flush-60s-light** — MICRO_BATCH (R4). A light source, 3–6 events per 60 s
flush. n=138, 29 bursts, period 60.0 s, CV 0.002, size 5, sep 1003x, duty 0.004.
Mean gap is 12.3 s, so R5 could never have fired here even if the structure were
absent — the unit of delivery, not the rate, decides.

**periodic-flush-empty-cycles** — UNKNOWN (R6, irregular bursts). A 30 s drain over a
slow source where 58 of 120 scheduled drains (48 %) find nothing, so silences of two
to three periods appear between deliveries. n=244 over 3600 s, 62 bursts, median
period 60.0 s (i.e. two periods), CV 0.500 > 0.35, median size 4, sep 804x, duty
0.004, mean gap 14.4 s. R4 fails on CV, so no schedule is confirmable; R5 cannot fire
because the burst-and-quiet structure is real; R6 is the honest answer, exactly as
section 4 says for a material share of empty flushes.

**periodic-flush-trickle** — STREAMING (R5). The same 30 s drain, but the sink writes
its payload to the feed in pieces that the consumer picks up as they appear, so the
flush's contents dribble across the whole period. n=2361 over 1800 s, mean gap
0.750 s, and the largest adjacent jump in the sorted positive gaps is 1.12x —
nowhere near the order-of-magnitude test — so no burst-and-quiet structure exists and
duty is ~1.

### irregular_micro_batches (3)

**irregular-trigger-bursts** — UNKNOWN (R6). A worker pulling a 4–15 event chunk per
upstream trigger. n=356 over 1740 s, 35 bursts, median period 38.4 s, **CV 0.486**
(1.4x over the 0.35 ceiling), size 11, sep 302x.

**irregular-human-paced** — UNKNOWN (R6). A person running an export when they
remember: 3–8 records, runs 10 s to 3 min apart. n=96, 19 bursts, median period
88.1 s, **CV 0.464**, size 5, sep 1454x. Human pacing is indistinguishable from
trigger pacing by timing alone (section 4), so MICRO_BATCH would be a guess.

**irregular-wide-scatter-large-bursts** — UNKNOWN (R6). A log shipper batching 10–40
lines, usually tens of seconds apart, sometimes several minutes. n=514 over 3360 s,
21 bursts, median period 38.9 s, **CV 0.535**, size 23, sep 257x. Bimodal pacing:
the CV, not the burst size, is what rules the schedule out.

### overlapping_batches (3)

**overlap-zero-gap-redelivery** — MICRO_BATCH (R4). A 60 s batch consumer where one
batch in three is redelivered in the same instant (50 zero gaps in the array, 10-event
bursts every third cycle). n=195, 29 bursts, period 60.0 s, CV 0.000, size 5, sep
1733x, duty 0.003. Redelivery is counted, not averaged away, and the schedule
survives it unchanged.

**overlap-mid-cycle-redelivery** — MICRO_BATCH (R4). A 120 s feed where one batch in
four is replayed 80 s late, landing while the next batch's window is open. n=216 over
3520 s, 36 bursts, period 120.0 s, CV 0.000, size 6, sep 1985x, duty 0.003. The
replay shows up as a 40 s period followed by an 80 s period, exactly the overlap
arithmetic of section 2; the 120 s clock is still the only period present.

**overlap-redelivery-fills-gaps** — STREAMING (R5). A 20 s batch writer whose payload
is re-read by a tailer that also replays earlier chunks, so every quiet gap is filled.
n=2493 over 1800 s, mean gap 0.714 s, gaps run 0.15–1.2 s and the largest adjacent
jump in the sorted gaps is 1.10x, so there is no order-of-magnitude split. Section 4:
what was observed is continuous delivery.

### sparse_and_idle (4)

**sparse-poisson-003** — UNKNOWN (R6, sparse/slow). A healthy feed at ~1 event/33 s.
n=205 over 7200 s, mean gap 33.96 s (3.4x over R5's 10 s ceiling), no burst structure,
window rate 0.028 events/s. Section 4: a sparse feed is not "almost STREAMING".

**stream-stops-dead** — UNKNOWN (R3, idle). A 1.2 events/s feed whose producer is
killed at 900 s inside a 3600 s window. n=1092, mean gap 0.824 s, then **idle
2700.1 s** against a 120 s cut, with no end-of-input. Silent is not finished.

**single-event-poll-45s** — UNKNOWN (R6, sparse/slow). A status poller on a fixed
45 s period, one record per response. n=80, mean gap 45.000 s, every gap identical.
Section 6: a single-event delivery on a regular period is a slow stream by timing
alone, and the 45 s mean gap blocks R5.

**stream-trailing-silence** — UNKNOWN (R3, idle). A followed file that stops growing
after 70 min of a 2 h window. n=6381, mean gap 0.658 s, **idle 3000.2 s**, no
end-of-input. Identical conclusion to `stream-stops-dead` from a different mechanism.

### runtime_change (3)

**runtime-stream-to-microbatch** — STREAMING, then MICRO_BATCH. Event-driven feed for
1200 s, then a 20 s commit interval. Before: n=2139, mean gap 0.561 s, no burst
structure → R5. After the change: n=441, 89 bursts, period 20.0 s, CV 0.004, size 5,
sep 274x, duty 0.014 → R4. Labelled on the pre-change window only; the two windows
are never averaged.

**runtime-microbatch-to-stream** — MICRO_BATCH, then STREAMING. A 15 s polling
consumer for 1200 s, then push. Before: n=383, 79 bursts, period 15.0 s, CV 0.005,
size 5, sep 251x → R4. After: n=3578, mean gap 0.503 s, no structure → R5. The
transition is recorded rather than voted on.

**runtime-stream-to-idle** — STREAMING, then UNKNOWN. A 1.5 events/s feed that stops
at 1200 s. Before: n=1804, mean gap 0.665 s → R5. After: no arrival at all in
[1200, 3600] s, idle 2401 s, no end-of-input → UNKNOWN (R3 idle; the 40-arrival floor
of R1 is not met either). A paused schedule and a dead stream look alike.

### duplicate_and_delayed (2)

**duplicate-10pct-stream** — STREAMING (R5). An at-least-once consumer group where
about one event in ten arrives twice in the same instant. n=2933 including 276
duplicates (276 zero gaps), mean gap 0.614 s. Duplicates are real arrivals and count,
and they compress the mean gap, but they create no order-of-magnitude gap split, so
the pattern stays R5.

**delayed-jittered-transport-clusters** — UNKNOWN (R6, irregular bursts). A
write-behind proxy that releases buffered events whenever a timer between 8 s and
200 s fires, so a 2 events/s source reaches the collector as clumps of ~124 events
(sep 1032x). n=3608 over 1730 s, 24 clusters, median period 58.3 s, **CV 0.553**.
Delay moved the arrivals later and created clusters the source rate did not have; the
clusters carry no confirmable schedule, so R6.

### transport_variants (3)

One arrival pattern, 332 arrivals, 59 bursts of 4–7 events on a 30 s clock, period
30.0 s, CV 0.003, size 6, sep 326x, duty 0.013 — identical `arrivals` arrays byte for
byte across the three entries.

**transport-sse-micro-batch** — MICRO_BATCH, `transport_hint: sse`.
**transport-http-poll-micro-batch** — MICRO_BATCH, `transport_hint: http_poll`.
**transport-file-tail-micro-batch** — MICRO_BATCH, `transport_hint: file_tail`.

If a detector returns three different labels here it is reading transport, and the
difference is a defect, not a finding.

## Where I departed from the brief's wording, and why

1. **`periodic-flush-empty-cycles` runs ~48 % empty flushes, not 40 %.** The brief asks
   for ~40 %; the rule's section 4 asks for a quiet gap that "becomes several periods
   long". With a strict 30 s clock and 40 % skipped cycles, 60 % of the observed
   inter-burst intervals are exactly one period, so MAD/median is exactly 0 and R4
   fires `MICRO_BATCH` — the rule's operational test and its own prose disagree at
   40 %. At 48 % the median interval is two periods, CV is 0.500 and both readings
   agree on `UNKNOWN`. I chose the operating point where the rule is unambiguous
   rather than ship a fixture that contradicts section 4.
2. **`single-event-poll-45s` polls every 45 s, not 60 s.** A 60 s single-event poll is
   0.0167 events/s, under the 0.02 events/s realism floor in Appendix A. 45 s gives
   0.0222 events/s and is the same pattern class (section 6, single-event on a regular
   period).
3. **Some windows end 30–60 s after the last burst** (`window_end()` in the generator
   for the irregular and trailing-burst fixtures). This keeps the trailing idle well
   away from R3's 120 s cut, so no fixture's reasoning depends on which burst happened
   to be last. It changes no other number: the burst statistics are computed over the
   window that is published.
4. **`stream-stops-dead` and `stream-trailing-silence` are both R3-idle fixtures.**
   The brief lists "stops and stays silent" and "stream followed by a long trailing
   silence" separately; they are the same rule outcome from different mechanisms, and
   both are kept because a detector can fail one and pass the other on window length
   alone (3600 s vs 7200 s, idle 2700 s vs 3000 s).

## Limits

- The labels are the rule's labels, not the detector's. A detector that disagrees with
  a fixture may be right about the world and wrong about this rule; this round scores
  the rule.
- The burst segmentation used in the check is one faithful reading of section 2, not
  the only one. Fixtures whose structure hinges on the segmentation (the trickle and
  redelivery-fills-gaps cases) are labelled by the arrival pattern itself — mean gap
  under 10 s and no gap an order of magnitude above its neighbours — so a different
  segmentation still cannot produce `MICRO_BATCH` from them without inventing a quiet
  time that is not in the data.
- No fixture probes the 900 s `MICRO_BATCH`/`BATCH` boundary from below with a
  long-period schedule: a 900+ s period needs 6 periods, i.e. 1.5 h of observation,
  which the 3 h window allows but the brief's category quotas do not ask for.
- `transport_hint` is recorded as context only and is never an input to the label.

## Hashes

    sha256  adversarial_generate.py     f3d883b6dc624c3929b47042bce4bb8f68d1e4ada5547a126be3120efeeaf5a8
    sha256  adversarial_fixtures.json   b37ff4f2608340e2b9adf0930828031702d82b2efc0b165c485af955aa8ac20d

`producer.sha256` inside the JSON equals the generator hash above; the script checks
that on every run.
