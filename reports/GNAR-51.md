# GNAR-51 — Architecture Checker outcome copy and input honesty

- PR: GeeteshSingh/Gnarchify#49
- Branch / head SHA: `GNAR-51-copy`, `f0e4aa31930aba3672e75c01bfdec29f0f100203`
- CI: run `49512424455` — all jobs pass, including `RELEASE_GATE (built bundle + browser harnesses)` (4m52s).
- Built branch verified locally with `vite preview`; public build under test was deployment `eded81a0` (source `007338d`).

## Per-item reproduction against https://livelens.pages.dev

| # | Item | Reproduced | Evidence |
|---|---|---|---|
| 1 | Passing rule describes what passed | yes — `ARCH-001` status `passed`, summary was the failure sentence, no outcome line | `evidence/before-gnar51-passing-rule-1440.png` |
| 2 | No projection from a bounded batch without a time basis | yes — `Throughput 2.56 MB/s`, `Daily volume 221 GB/day`, `Retained volume 6.64 TB`, no duration/total-events field | `evidence/before-gnar51-bounded-projection-1440.png` |
| 3 | Assumption labels next to numbers | yes — estimate rows had arithmetic only, no assumption text | `evidence/before-gnar51-passing-rule-1440.png` |
| 4 | Invalid rates rejected, not clamped | yes — rate `-5` became `0`, no `aria-invalid`, no error, `0.00 B/s` shown | `evidence/before-gnar51-invalid-rate-1440.png` |
| 5 | Ruleset version surfaced from data | partial — intro already read `at version v1` from `report.version`; no per-outcome version | `evidence/gnar51-reproduction_2026-12-15.json` |
| 6 | No production-readiness implication | no false claim — copy already said "not production readiness"; only the `What is suitable` heading implied fitness, so it was reworded | `evidence/gnar51-reproduction_2026-12-15.md` |

## What changed

- `frontend/src/playground/checker.ts`
  - `RuleHit.outcome`: passing rules get `${id} satisfied on ruleset ${version}: <label value>, …` built from the rule's `uses` values. Version comes from the JSON document.
  - `parseNumberInput(raw, field)`: one shared validate path; rejects non-numeric, negative, or zero-where-meaningless values with a message and returns `null` (never clamps).
  - `derive()`: for `bounded_batch`, rate/throughput/daily/retained are null unless `batchDurationSeconds` or `batchTotalEvents` is supplied; `sparkJustified` and `highRate` use the effective rate too. Adds `batchVolumeBytes`.
  - `buildEstimates()`: blocks all volume output with an inline explanation when no time basis exists; every `Estimate` now carries `assumptions`; adds a measured `Batch volume` when total events are given, and labels bounded daily/retained figures as projections.
- `frontend/src/routes/ArchitectureChecker.tsx`
  - Passing summary shows the rule title; body shows the `Outcome:` line.
  - `Num` accepts a `NumberField`, validates inline (`role="alert"`, `aria-invalid`, `aria-describedby`), and is remounted on starter load via `loadCount`.
  - Bounded-batch duration / total-events inputs added under Advanced → Volume and retention.
  - Estimates render their assumption lines; `insufficient_information` reads **Not evaluated**.
  - Suitable section heading and the findings intro reworded away from fitness/production readiness.
- `frontend/src/playground/starters.ts`: new fields default to `null`.
- `frontend/scripts/architecture-harness.mjs`: new assertions for passing outcome content, ruleset version from JSON, invalid rate (inline error, no clamped figure, rule not evaluated), bounded batch blocked then unblocked by total events, and keyboard tabs + input focus rings at 390.
- `frontend/scripts/architecture.test.mjs`: unit tests for outcome content, projection gating, assumption labels, and numeric validation.
- Docs: `STATUS.md`, `docs/BACKLOG.md` (UI-51), `docs/EVIDENCE.md`.

## Exact copy added or changed

- Passing outcome: `Outcome: ARCH-001 satisfied on ruleset v1: Workload streaming, Processing engine spark, Checkpointing yes.`
- Blocked projection: label `Volume projection blocked`; value `needs a time basis`; arithmetic `A bounded batch has no throughput or retention figure until you enter its duration or total event count.`; assumption `Add Duration (seconds) or Total events under Advanced → Volume and retention; the projection stays blocked until then.`
- Invalid input: `Enter a number, or leave this field blank.` / `Enter a value of at least 1, or leave this field blank.` / `Enter zero or a positive number, or leave this field blank.` (retention).
- Status label: `Insufficient information` → `Not evaluated` (chip and group).
- Findings intro: `{n} of 10 checks raised something at ruleset {version}. A clean result means these structural rules held on the input you gave, not production readiness.`
- Suitable section: heading `Rules that passed on this input`; line `Passing means these structural rules held on the input you gave — not production readiness.`
- Estimate assumptions: sustained rate / full 24 h steady traffic / retention repetition ignores replication and compression / usable capacity / bounded-batch repetition is a projection.

## Verification

- `frontend/scripts/architecture-harness.mjs` against `vite preview`: PASS; axe 0 and painted contrast 0 at 1440/390 in both themes; no horizontal overflow; keyboard tabs and every visited input show a focus ring at 390. Raw output in `evidence/gnar51-architecture-harness_2026-12-15.log` and `.json`.
- `bash frontend/scripts/gate-release.sh`: all five harnesses PASS (`evidence/gnar51-release-gate_2026-12-15.log`).
- `npm test`: 154/154 pass. `npx tsc --noEmit`: clean. `npm run build`: clean.
- GitHub CI run 49512424455: `Tests, build and audits`, `PIPELINE_REPLAY`, `SPARK_PROFILE`, `RELEASE_GATE`, GitGuardian all pass.

## Skipped / limits

- No redesign or restyle; the frozen visual direction is untouched.
- Item 6 was not a false claim; only the "What is suitable" heading implied fitness and was reworded.
- The bounded-batch projection still *projects* when a duration is supplied (labelled as such); it does not claim a measured day. A total-events-only batch shows a measured batch volume and no daily figure.
- No merge, no deploy, per the brief.
