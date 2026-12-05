# Skill effectiveness — method and today's baseline

Rule: token savings are reported only when measured, never inferred from smaller code
(`CREW.md` §Skills). This file states what is measurable today, with the numbers and the method,
and marks everything else **not yet measurable**. No saving is claimed.

Measured 2026-12-06 on the installed tree in this repository (see `docs/SKILL_VETTING.md` and
`evidence/skill_pin_2026-12-06.json`).

## 1. Token-counting method

Counts come from `tiktoken` 0.14.0 (`~/.capy/work/venvs/tokcount`, outside the repository) with
two encodings reported side by side, `o200k_base` and `cl100k_base`, each as
`len(enc.encode(text))` over the exact UTF-8 file text. No agent runtime is assumed to use either
encoder, so the token figures are **estimates under a named tokenizer**, not the runtime's own
count. Where a tokenizer-independent figure is wanted, bytes are given as well; `bytes/4` is
listed only as a sanity band, never as a measurement.

## 2. Always-resident metadata cost

What a host must carry before any task, per skill: the frontmatter `name` + folded `description`
(the text a skill index shows).

| Skill | metadata bytes | tokens `o200k_base` | tokens `cl100k_base` | bytes/4 (band only) |
|---|---|---|---|---|
| ui-ux-pro-max | 528 | 118 | 119 | 132 |
| impeccable | 218 | 50 | 50 | 55 |
| ponytail (as project instructions) | 3 085 | 745 | 749 | 771 |

Ponytail has no skill metadata because it is not installed as a skill: its whole resident cost is
the distilled `AGENTS.md`. A skill install of the same content would have added a ~120-token
description on top, which is why the instruction form was chosen.

Total always-resident cost of the installed set: **168 tokens** (`o200k_base`) of skill metadata
plus **745 tokens** for `AGENTS.md` = **913 tokens**. For comparison, `AGENTS.md` alone is
3 085 bytes.

## 3. Per-load cost of each SKILL.md

What a thread pays when the skill's body is loaded for a task.

| Skill | SKILL.md bytes | tokens `o200k_base` | tokens `cl100k_base` |
|---|---|---|---|
| ui-ux-pro-max | 18 121 | 4 271 | 4 282 |
| impeccable | 12 679 | 2 901 | 2 913 |

On-demand references, not resident and not loaded unless a task needs them (largest few,
`o200k_base`):

| File | bytes | tokens |
|---|---|---|
| `ui-ux-pro-max/references/quick-reference.md` | 27 369 | 6 541 |
| `ui-ux-pro-max/references/pro-rules.md` | 10 909 | 2 321 |
| `ui-ux-pro-max/data/styles.csv` (one catalog of 30) | 152 958 | 39 177 |
| `impeccable/reference/critique.md` | 29 418 | 6 844 |
| `impeccable/reference/critique-rubric.md` | 19 937 | 4 363 |

Whole-catalog total: `ui-ux-pro-max/data/` is 3.2 MB, `impeccable/reference/` is 449 249 bytes
across 50 files. Both are **data on disk, not context**: the scripts read the CSVs, so a search
costs one `SKILL.md` load plus a few hundred bytes of CLI output — never the catalog.

## 4. How per-thread consumption is attributed later

The mechanism, defined now so it can be applied without renegotiation:

1. **Subject.** One thread, one task class, one skill. Example task classes for this project:
   "add a Gold window aggregation", "write a dashboard screen", "critique a screen's screenshots".
2. **Treatment.** The thread's reported token counts (input, output, cache reads/writes), read
   from the thread's own record once it ends.
3. **Baseline.** A no-skill run of the same task class, in the same phase, on the same machine,
   with a comparable brief. Difficulty differs between tasks, so this is a paired comparison over
   several tasks, never a single thread.
4. **Reported metric.** Median tokens per task class for treatment and baseline, plus the number
   of tasks on each side. A single pair is recorded as an anecdote and labelled as such.
5. **What is excluded from the claim.** Wall-clock, code size (LOC), and "smaller diff" are not
   token savings and are not reported as such.

**Not yet measurable today.** No thread has run with a skill loaded against a matching baseline,
so there is no treatment/baseline pair to report. Phase D (design system generation, dashboard
screens) and Phase E (critique on screenshots) are the first points where pairs exist. Until
then the answer to "does a skill save tokens?" is: not measured, and the honest baseline is only
the resident and per-load cost above.

## 5. Design-skill idempotency, stated as a measurable condition

`ui-ux-pro-max` runs **once** at Phase D; `impeccable` runs **once per material screen change**.
Measurable proxy for "unchanged screens": the frontend source tree's content hash (a `git`
tree id or a sha256 over the screen's source files) recorded beside each critique. A second
critique with an identical hash is a defect in the process, not a re-measurement.

## 6. What this document does not claim

- It does not claim the skills make the agent produce less code, faster, or cheaper. Those would
  need the paired measurement in §4.
- It does not claim the hosted runtime's tokenizer matches either encoder.
- It does not count the size of `.agents/skills/` on disk (4.6 MB) as context cost; it is not
  loaded unless a command reads a specific file.
