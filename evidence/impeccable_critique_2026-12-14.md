# Impeccable critique — Phase 5 final capture set (2026-12-14)

⚠️ DEGRADED: single-context (delegated run — the impeccable engine and its sub-agents are
deliberately not installed here; see `.agents/skills/impeccable/INSTALL-NOTE.md`). Detector
(`impeccable detect`) unavailable by that contract; Assessment B below uses the measured
browser evidence instead, clearly labelled.

**Target set.** The 60 viewport captures plus the idle-home matrix and section crops in
`evidence/polish_2026-12-14/` (`*-{light,dark}-{1440,390}.png`, `crops/`), taken against the
live local stack (seeded control plane + Vite + headless Chrome) at commit of this branch.
One critique, one application pass; captures were re-shot after the applied changes.

## Assessment A — design review

**Design-specificity verdict.** Grounded. The evidence-first vocabulary ("not measured",
recorded vs simulated chips, quarantine reason codes, the five-stage journey) could not belong
to a generic dashboard. The restraint (no gradients, no decorative shadows, hairline rules,
one accent) reads as instrument, not marketing, which fits the Operate/Read modes. The
playground is the one place where expression is allowed, and it stays inside the same type
scale.

### Heuristic scores

| # | Heuristic | Score | Next point comes from |
|---|---|---|---|
| 1 | Visibility of status | 4 | — (playback status, stale bars, loading/error/empty states all present) |
| 2 | Match with real world | 3 | F4 (checker still shows rule ids as the strongest tag in a row) |
| 3 | User control and freedom | 4 | — (pause/step/reset, back links, no dead ends) |
| 4 | Consistency and standards | 4 | — (one tag system, one panel rhythm, one disabled-explanation pattern) |
| 5 | Error prevention | 3 | F5 (destructive remove confirm could state what is kept vs deleted in the button, not only the body) |
| 6 | Recognition over recall | 3 | F6 (playground evidence disclosure now good; provenance column still asks the reader to parse a path) |
| 7 | Flexibility and efficiency | 3 | F7 (no way to jump between playground steps from the step title) |
| 8 | Aesthetic and minimalist design | 4 | — |
| 9 | Error recovery | 3 | F5 |
| 10 | Help and documentation | 3 | F1-resolved (evidence provenance is now one click away); F8 (static-deploy note lives in docs, not on the landing page) |

### Cognitive load

Within budget on every workspace screen: one primary number set per panel, ≤4 decision chips
visible at once. The playground deliberately carries more (scenario, controls, five stages,
notes, records) but separates them into labelled sections and states the reconciliation
arithmetic, so a first-time reader has one checkable fact instead of inferred subtraction.

### Emotional journey

Idle home is the only valley (nothing is being measured) and it now reassures with a concrete
next step plus a no-setup way to understand the system. Peak is the failure/active home, where
the failing source leads and its recorded error is shown verbatim.

### Strengths

1. Honesty is structural: "not measured" cannot render as zero, and the new reconciliation
   line refuses to show a split where validation has not run.
2. One visual grammar across public and operator surfaces: same tag semantics, same panel head,
   same type scale, so moving between playground and workspace does not re-teach the reader.
3. Evidence is now one level deep everywhere it is claimed, with the exact path and a copy
   control, which is what a reviewer actually needs.

### Findings

| id | P | Heuristic | Location | Wrong | Fix |
|---|---|---|---|---|---|
| F1 | P2 | 10 | `.stage-facts` (playground stage card) | "Current state: Working" repeated the state tag directly above it, costing a row of scarce card height. | **Applied once**: removed the row; the tag is the state. |
| F2 | P2 | 8 | `.stage-evidence > summary` | The summary rendered as an uppercase micro label, so it looked like another fact heading rather than the disclosure it is. | **Applied once**: sentence-case caption-weight summary ("Show exact evidence path"). |
| F3 | P3 | 6 | Playground record table, `Provenance` column | Long capture path wrapped mid-token and dominated the row. | Deferred: it is the column's purpose and is secondary text; shortening it would hide the provenance the page promises. |
| F4 | P3 | 2 | Checker finding rows | The status chip is first and the rule id second, so the eye lands on `ARCH-00x`-adjacent chrome before the finding text. | Deferred: ids are stable references the rule doc cites; changing order would break muscle memory with the doc. |
| F5 | P3 | 5/9 | Sources remove dialog | The confirm button says "Remove" while the keep-vs-purge consequence sits in the body copy. | Deferred: consequence is already explicit inline and the button is guarded; a second wording pass was not worth another capture cycle. |
| F6 | P3 | 6 | Recorded runs | On a machine with no artifacts the screen is an error panel; a reader cannot tell artefact publishing is a one-command step. | Deferred: the message names `scripts/export_demo_replay.py` and the contract doc. |
| F7 | P3 | 7 | Playground step title | No direct control to move between steps from the heading. | Deferred: Playback group already provides step/reset and is adjacent. |
| F8 | P3 | 10 | Landing | A reader who wants to host the public build finds that in docs, not on the page. | Deferred for scope: the landing page is a product explanation, not a deploy guide; `docs/STATIC_DEPLOY.md` is linked from the frontend README. |

## Assessment B — measured browser evidence

Deterministic detector unavailable by the install contract; this is the substitute evidence,
from `evidence/polish_2026-12-14/harness.log` and `polish-transcript.json`:

- axe (wcag2a/2aa/21a/21aa/22aa): **0 violations** across 60 surface × theme × viewport cases.
- Painted-surface contrast probe (resolves SVG fill and the nearest painted background):
  **0 failures** across the same 60 cases.
- Horizontal overflow at 390: **0** across 15 surface/theme cases.
- Keyboard: every focusable control reached on all 15 surfaces; **0** focus-visible controls
  without a ring; reduced motion stops the playback animation.

## Disposition

F1 and F2 applied in one pass; the final capture set was regenerated afterwards and is what
this critique reviews. F3–F8 recorded as P3 with reasons; none blocks the phase gate.

Questions skipped: delegated run.
