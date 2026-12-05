# Detector evaluation

Owner: GNAR-5. Frozen detector config hash `b8fb072880a5cc1c` (tick 5 s, confirm 3).
This document covers the **adversarial round**. The earlier synthetic dev/held-out
rounds are summarised in `docs/EVIDENCE.md` and `evidence/detector_eval_*.md`; the
boundary behaviour is in `evidence/stress_sweep.md`. None of those files was edited.

## 1. What this round was for

The held-out suite reports strict accuracy 1.000 on 104 samples. That number is a
statement about the fixtures, not about real feeds: the same author wrote the
generators and the detector, so ground truth is the generator's intent. This round
adds the three things that number lacked — a **written labelling rule** applied
before any fixture existed, a **different author** for the fixtures, and **categories
chosen to attack specific failure modes** rather than to resample the same ones.

Files:

| What | Where |
|---|---|
| Labelling rule, fixture format (Appendix A) | `docs/DETECTOR_LABELLING_RULE.md`, sha256 `a599914e…` |
| Fixtures (27, 8 categories) | `tests/fixtures/adversarial/adversarial_fixtures.json`, sha256 `b37ff4f2…` |
| Their generator (stdlib only) | `tests/fixtures/adversarial/adversarial_generate.py`, sha256 `f3d883b6…` |
| Author's per-fixture reasoning | `tests/fixtures/adversarial/NOTES.md` |
| Results | `evidence/detector_adversarial_2026-12-06.md` / `.json` |
| Loader, validator | `src/livelens/eval/adversarial.py` |
| Evaluator (+ stability and margin analyses) | `scripts/evaluate_adversarial.py` |
| Tests | `tests/test_detector_adversarial.py` |

Reproduce:

```
python3 scripts/evaluate_adversarial.py --date 2026-12-06
python3 -m unittest discover -s tests -v
```

## 2. Independence, stated exactly

- The fixtures were authored by a **separate agent** (Capy subagent, "independent
  fixture author"), not by the detector's author.
- It was given the labelling rule, the fixture format and realism constraints only.
  Its generator imports `hashlib`, `json`, `math`, `os`, `sys` and nothing else; it
  contains no detector code, and it re-derives every label from the emitted arrival
  array with a small rule engine written from the rule's sections 2–3.
- **Machine-level isolation was not achieved.** Cloud machines need Capy credits this
  organisation does not have, so the author ran on the same device, sandboxed to
  `~/.capy/work/adversarial-author/` which contained only `RULE.md`, and was
  instructed not to read the repository. That separation is verified by inspection of
  its generator (no imports of project code, no thresholds copied in) and by the fact
  that the labels follow the rule's wording rather than the detector's behaviour — not
  by a hardware boundary.
- I ran the evaluation and wrote the rule; I did not author the fixtures. The rule was
  committed (`0ea1d16`) before the author started, and the fixtures cite its sha256.
- Regeneration is byte-identical: `python3 tests/fixtures/adversarial/adversarial_generate.py`
  reproduces sha256 `b37ff4f2…`.

## 3. Labelling rule in one paragraph

Three things are kept apart: **transport** (how bytes arrive), the **observed arrival
pattern** (from ingest timestamps and an end-of-input flag only) and the **inferred
workload**. Labels come from the pattern alone. Rules in order: R1 evidence sufficiency
(≥40 arrivals, ≥120 s, ≥6 burst periods for any schedule claim); R2 bounded and
complete → `BATCH`; R3 idle beyond `max(120 s, 5 periods)` → `UNKNOWN`; R4 regular
bursts (period robust CV ≤ 0.35, ≥2 events, ≥10× quiet-to-internal gap, duty ≤ 0.25) →
`MICRO_BATCH` if the period is ≤ 900 s else `BATCH`; R5 no schedule and mean gap ≤ 10 s
→ `STREAMING`; R6 otherwise `UNKNOWN` with a reason. `UNKNOWN` is a legitimate outcome.

## 4. Results

27 fixtures, 30 scored samples (the 3 runtime-change fixtures carry a before and an
after sample), 36,869 events, 0.9 s wall.

| category | n | strict | lenient | UNKNOWN rate | abstained on a definite fixture |
|---|---|---|---|---|---|
| control | 4 | 4 | 4 | 0.00 | 0.00 |
| periodic_event_driven | 5 | 5 | 5 | 0.20 | 0.00 |
| irregular_micro_batches | 3 | 3 | 3 | 1.00 | n/a (all labels UNKNOWN) |
| overlapping_batches | 3 | 3 | 3 | 0.00 | 0.00 |
| sparse_and_idle | 4 | 4 | 4 | 1.00 | n/a (all labels UNKNOWN) |
| runtime_change | 6 | 6 | 6 | 0.17 | 0.00 |
| duplicate_and_delayed | 2 | 2 | 2 | 0.50 | 0.00 |
| transport_variants | 3 | 3 | 3 | 0.00 | 0.00 |

Confusion matrix (rows expected, columns committed; diagonal only):

| | STREAMING | MICRO_BATCH | BATCH | UNKNOWN |
|---|---|---|---|---|
| STREAMING | 8 | 0 | 0 | 0 |
| MICRO_BATCH | 0 | 11 | 0 | 0 |
| BATCH | 0 | 0 | 1 | 0 |
| UNKNOWN | 0 | 0 | 0 | 10 |

No confusion anywhere. All 10 committed `UNKNOWN`s were the honest answer; the
detector never abstained where the rule had an answer.

Selected fixtures and what they show:

| fixture | rule | label | detector |
|---|---|---|---|
| `periodic-flush-trickle` (flush contents spread over 60% of the period) | R5 | STREAMING | STREAMING |
| `periodic-flush-empty-cycles` (48% of scheduled flushes empty) | R6 | UNKNOWN | UNKNOWN |
| `overlap-zero-gap-redelivery`, `overlap-mid-cycle-redelivery` | R4 | MICRO_BATCH | MICRO_BATCH |
| `overlap-redelivery-fills-gaps` | R5 | STREAMING | STREAMING |
| `stream-stops-dead`, `stream-trailing-silence` | R3 | UNKNOWN | UNKNOWN |
| `single-event-poll-45s`, `sparse-poisson-003` | R6 | UNKNOWN | UNKNOWN |
| `delayed-jittered-transport-clusters` | R6 | UNKNOWN | UNKNOWN |
| `runtime-stream-to-microbatch` | R5 → R4 | STREAMING → MICRO_BATCH | both committed, transition after 215 s / 50 events |
| `runtime-microbatch-to-stream` | R4 → R5 | MICRO_BATCH → STREAMING | transition after 50 s / 107 events |
| `runtime-stream-to-idle` | R5 → R3 | STREAMING → UNKNOWN | transition after 130 s |

**Transport invariance.** The three `transport_variants` fixtures carry one identical
332-arrival array delivered as SSE, HTTP poll and file tail. The committed label series
are identical tick for tick, and `tests/test_detector_adversarial.py` asserts it. The
workload classifier does not read transport; the same pattern is one label.

**Confidence.** Reported as an **uncalibrated heuristic score**, not a probability.
Mean score 0.723 overall; 0.833 for committed `MICRO_BATCH` (the value is a minimum of
three margins and clusters hard), 0.500 for `UNKNOWN` (a constant), 0.169–0.945 for
`STREAMING`. Score-vs-outcome ECE-style gap 0.277 on 30 perfectly classified samples —
the table is there to show the score is not a probability. **No calibrator was fitted
on these results**; doing so would be in-sample and would demonstrate nothing.

## 5. Stability and boundary margin

Two analyses run by the evaluator on the frozen config, no threshold touched:

- **Small perturbations** (drop one interior arrival, duplicate one, shift one earlier,
  drop 1%): **0/81 changed any final label.**
- **Boundary margin audit** (each of 10 thresholds moved over ×0.6–×1.6 in 10 steps):
  **26/27 fixtures never changed label at all**; the only fixture that flips needs
  `min_median_burst_size` raised 60% (2.0 → 3.2). Median nearest flip is at the edge of
  the grid, i.e. beyond ±40%.

## 6. Flap behaviour (a finding, not a fix)

Mean excess label changes 1.111 per fixture, max 8. The max is
`periodic-flush-empty-cycles`, which alternates `UNKNOWN ↔ MICRO_BATCH` eight times
between 1715 s and 3395 s as empty cycles accumulate and the period statistic crosses
the CV boundary; it settles on `UNKNOWN`, which is correct. `overlap-mid-cycle-redelivery`
double-flips mid-window before settling. Several fixtures pass through `STREAMING` for
15–25 s during warm-up before their structure confirms.

These are consequences of a sliding window over a moving statistic, not threshold bugs.
No threshold was changed to quieten them, and none should be without a new config hash,
a dev-run entry, a regenerated held-out suite and its own evidence.

## 7. What this round proves, and what it does not

**Proves.** That the four labels are applied consistently with a rule written before the
fixtures existed and applied by someone other than the detector's author; that the
specific hard shapes in section 4 — scheduled flushes fed by events, trickling flushes,
empty cycles, redelivery during and between batches, dead and silent streams, sparse
feeds, delayed clustering, three runtime changes — get the rule's answer; that the
classifier is blind to transport; that labels are stable under small perturbation; and
that no genuine defect in the frozen detector was exposed.

**Does not prove** real-world generalisation, and the reason is structural:

1. **The rule and the detector share their numbers.** The labelling rule has to state
   operational cut-offs, and it states the same ones the detector implements (CV 0.35,
   duty 0.25, separation 30, 900 s, 10 s, 120 s) because both derive from ADR-002. An
   author faithful to the rule therefore labels exactly where the detector draws its
   lines. Independence of *authorship* is not independence of *criterion*.
2. **The margin audit says the fixtures are interior.** 26/27 do not flip under a ±40%
   change in any threshold: the suite tests that the taxonomy is applied, not where it
   breaks. Where it breaks is `evidence/stress_sweep.md`, and this round did not
   contradict it.
3. **The author discarded authored-vs-engine disagreements** (its generator aborts
   when its own rule engine disagrees with the intended label), which removes precisely
   the ambiguous cases a timing-only classifier is most likely to miss.
4. **Real feeds are absent.** No captured real-feed traffic was classified; V1-09 is
   still blocked by network access.
5. **Rule v1 has a documented ambiguity**, found by the author: at ~40% empty flush
   cycles the operational CV test still fires R4 while section 4's prose says the
   structure is gone. The fixture was placed at 48%, where both readings agree on
   `UNKNOWN`. A rule v2 must resolve the conflict instead of stepping around it.

So: the adversarial suite is a **specification-conformance check with an independent
implementer**, not an accuracy claim. 30/30 here says the detector does what the written
rule says; it says nothing about whether the rule is the right description of any real
producer.

## 8. No defect, no threshold change

No genuine defect was found, so the detector was not modified: `src/livelens/detect/`
is untouched, and `scripts/evaluate_adversarial.py` refuses to run if the config hash is
not `b8fb072880a5cc1c` (`test_evaluator_refuses_a_moved_config_hash`). There is therefore
no before/after evidence to show; the absence of a defect is the recorded outcome.

## 9. Next round, in priority order

1. **Rule v2 with semantics-based labels.** Label from what the producer is doing (a
   schedule with a declared cadence; an event-driven feed; a finite body), then ask
   whether timing-only classification can recover it. That separates "is the rule
   right" from "is the implementation faithful", which this round could not.
2. **Boundary fixtures**, labelled by the same rule, placed at duty 0.25±0.02, CV
   0.35±0.03, burst size 2±1, spread/period 0.20–0.30, period 900 s±10%, and rate
   0.08–0.12 events/s, with the rule stating what the honest label is at each.
3. **Real captures** (V1-09) once network is available; that is the only route to a
   claim about real feeds.
4. **Flap policy for decaying schedules** — decide whether `periodic-flush-empty-cycles`
   should ramp to `UNKNOWN` once instead of oscillating; that is a design decision
   needing an ADR, not a threshold edit.
