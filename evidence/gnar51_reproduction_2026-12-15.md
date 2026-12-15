# GNAR-51 — Architecture Checker outcome copy and input honesty

Reproduced against the public build `https://livelens.pages.dev` (deployment `eded81a0`, source `007338d`) in a
fresh Chrome 154 context over CDP at 1440×900 and 390×844 on 2026-12-15. Machine capture:
`evidence/gnar51-reproduction_2026-12-15.json` (from `~/.capy/work/repro-gnar51.mjs`).

| # | Complaint | Reproduced? | Evidence |
|---|---|---|---|
| 1 | A passing rule reads as a bare verdict with no measured outcome | **yes** | ARCH-001 status `passed`, summary text `A continuously running stateful job has checkpointing switched off.` (the failure sentence), detail body has no outcome line; the summary list is bare rule titles. `before-gnar51-passing-rule-1440.png` |
| 2 | Volume/retention projected from a bounded batch with no time basis | **yes** | Bounded CSV starter: `Throughput 2.56 MB/s`, `Daily volume 221 GB/day`, `Retained volume 6.64 TB`, with no duration or total-events field in the form. `before-gnar51-bounded-projection-1440.png` |
| 3 | Inferred figures shown without assumption labels | **yes** | Every estimate row had the arithmetic and no assumption text; the daily/retained figures assumed a full 24 h steady state implicitly. `before-gnar51-passing-rule-1440.png` |
| 4 | Invalid numeric input silently clamped | **yes** | Setting the event rate to `-5` produced input value `0`, `aria-invalid` absent, no inline error, and estimates `0.00 B/s / 0.00 B/day`. `before-gnar51-invalid-rate-1440.png` |
| 5 | Ruleset version not surfaced per outcome | **partial** | The findings intro already rendered `at version v1` from `report.version` (data, not hardcoded), but no outcome line carried the version. Now every passing outcome states the ruleset version. |
| 6 | Copy implying a green checker means production-ready | **no false claim found** | Existing copy already said `A clean result is not production readiness` and the disclaimer said `not production readiness`. The only implied claim was the heading `What is suitable`; reworded to `Rules that passed on this input` plus an explicit "not production readiness" line. |

No complaint was invented or "fixed" without a reproduced characteristic above.
