# GNAR-55 P1 correctness — reproduction and fix (2026-12-15)

Public build reproduced first: **https://livelens.pages.dev**, deployment
`91b4ff79-7055-4acf-8f09-f30175fd8725`, source `8a902ee`. Fresh headless Chrome context
(Chromium 159.0.8154.6, CDP), 1440×900, light theme. The fixes were then verified against a
`vite preview` of the built branch (`npm run build` then `vite preview` on a spare port) with the
same script.

Script: `evidence/GNAR-55/repro_live.mjs` (drives `#playground/architecture` and
`#playground?scenario=quarantine`). Raw before/after output:
`/home/geeteshsingh/.capy/work/GNAR-55/repro_before.out` and `repro_after.out`.
Screenshots: `evidence/GNAR-55/before-shots/`, `evidence/GNAR-55/after-shots/`.

Commands run (in `frontend/`):

```
npm ci
npx tsc --noEmit
npm test                      # 160/160 pass
npm run build                 # tsc --noEmit && vite build
npx vite preview --host 127.0.0.1 --port <spare> --strictPort
```

## Item 1 — ARCH-007 success wording in every rendering path — reproduced: YES

Passing ARCH-007 (workload `bounded_batch`, buffering `file`).

- Findings-list summary (before): `● Passed ARCH-007 Kafka used for a bounded batch where it adds no value`
  — the failure-shaped **rule title**, not the outcome.
- Per-rule expanded detail (before): `Outcome: ARCH-007 satisfied on ruleset v1: Workload bounded_batch, Buffering strategy file.` — correct.
- Summary/verdict "Rules that passed on this input" (before): listed the failure-shaped title
  `Kafka used for a bounded batch where it adds no value`.

So two of three paths showed a failure-shaped sentence for a pass. After the fix all three show the
same text:

`ARCH-007 satisfied on ruleset v1: Workload bounded_batch, Buffering strategy file.`

Root fix: one shared `formatRuleOutcome(hit, version)` in `frontend/src/playground/checker.ts` drives
every rule outcome from rule id + ruleset version + the `used` measured facts; `RuleHit.outcome` is
now always populated, `report.suitable` became the outcome strings, and `ArchitectureChecker.tsx`
renders `f.outcome` in the list summary and the verdict block (and no longer shows the failure-shaped
title for a passing rule in the expanded detail).

## Item 2 — Playground reconciliation names what it counts — reproduced: YES

- Before (quarantine step 3, pending > 0): `Counters reconcile: 38 received = 14 accepted + 6 quarantined + 18 pending. …`
- After: `Counters reconcile: 38 records reached Clean = 14 accepted + 6 quarantined + 18 pending. …`

The identity now names the **Clean** stage at every step of every scenario (equation and numbers kept).
Same wording change applies to the not-yet-processed branch.

## Item 3 — No explanation when pending is zero — reproduced: YES

- Before (normal step 1, pending 0): `0 received = 0 accepted + 0 quarantined + 0 pending — the pending records are stored and waiting at Clean.`
- Before (quarantine step 4, pending 0): `… + 0 pending. Nothing is left pending at Clean.` and the stage note `No new invalid rows are pending, so Clean returns to green.`
- After (pending 0): `0 records reached Clean = 0 accepted + 0 quarantined + 0 pending.` — no pending explanation; the stage note reads `No new invalid rows arrive, so Clean returns to green.`
- After (pending > 0): the pending explanation is still shown (step 3 keeps the `18 pending … stored but not yet validated` sentence).

The equation keeps its `pending` term (a number, per Item 2); only the prose explaining pending is
omitted when `pending === 0`.

## Item 4 — Sweep — reproduced/passed: YES

- All four scenarios every step: `received = accepted + quarantined + pending`, no NaN/undefined/blank;
  the source-failure scenario keeps exactly one red root cause (`collect`) with amber dependants.
- All four architecture presets load, validate and render their own ARCH-007 workload/buffering facts
  (no stale result, 10 counts present, groups non-empty).
- Regression assertions added for both ARCH-007 rendering locations (list summary + verdict block
  equal the expanded detail), zero-pending explanation absence, and the stage-named reconciliation
  sentence — see `evidence/GNAR-55/harness/`.

## Harnesses

`frontend/scripts/architecture-harness.mjs` and `frontend/scripts/playground-harness.mjs`, run
against `vite preview`, exit 0. Logs and transcripts:

- `evidence/GNAR-55/harness/architecture-harness.log`, `architecture-harness.json` (axe 0, painted
  contrast 0 at 1440×900 and 390×844, both themes).
- `evidence/GNAR-55/harness/playground-harness.log`, `playground-harness-transcript.json` (theme/viewport
  matrix, 0.00 px geometry delta, axe 0, no 390 overflow).
