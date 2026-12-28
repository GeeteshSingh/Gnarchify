# Lens Assistant Contract

Status: binding for any phase that renders the Lens. Companion to `docs/V2_CREATIVE_DIRECTION.md` §8.

## 1. Purpose and non-purpose

The Lens is a **deterministic focus assistant**. It reads application state and the two pure engines already in
the repo (scenario engine, architecture rule engine) plus the existing read-only API responses, and explains
what the user is looking at. It is never a chat, never generative, and has no model, network call, or API key.

Explicitly out of scope for V2: free-text prompts, conversation history, "thinking" animations, task execution,
simulated success, recommendations not derived from a written rule/explanation string, and any claim not backed
by a displayed value.

## 2. State machine

States and the single signal that owns each. A state is a pure function of application signals:
`lensState(signals) -> LensState`. No timers may create a state; a timer may only trigger an exit from
`recovery` or `processing` after the underlying signal has settled.

| State | Enter when (all are real signals) | Exit when |
|---|---|---|
| `idle` | No target selected and no pending/error signal | A target is selected or another state's signal becomes true |
| `explaining` | A target is selected: stage id, scenario step, record, rule id, chart point, source row | Selection clears or another state's signal becomes true |
| `validating` | Architecture Studio has a design whose evaluation inputs changed and evaluation is pending, **or** the checker is rendering a report | Evaluation completes → `explaining` (with the top finding) or `idle` |
| `processing` | A real pending operation: `useDeferredFlag(true)`, single-flight request in flight, scenario step transition in progress | Operation settles → success `explaining`/idle, error `failure` |
| `waiting` | Required user input is missing: a required field is blank, runtime is required on a static host, or confirmation is needed before an irreversible action | User supplies it or cancels |
| `warning` | Engine status is `degraded` (stage state, rule severity `warning` fired, resilience budget breached) and no failure is active | Signal clears or escalates |
| `failure` | Engine status `failed`, HTTP error, replay integrity failure, timeout, validation error | Recovery begins or the error is dismissed |
| `recovery` | A signal that previously drove `warning`/`failure` is observed working again in the same session (e.g. source poll succeeds after failure; retry succeeds; step returns to healthy) | 4 s (2400 ms visible + screenshotable) or next state; under reduced motion the text changes immediately and stays until acknowledged |

Priority when several signals are true: `failure` > `warning` > `processing` > `validating` > `waiting` >
`recovery` > `explaining` > `idle`. (A failure outranks everything; an explanation never hides a failure.)

## 3. Signals it reads (no new data sources)

| Signal source | Read | Used by |
|---|---|---|
| Scenario engine (`playground/scenarios.ts`, `playback.ts`) | current `PlaygroundStep`: `title`, `notes.whatHappened`, `notes.why`, `notes.recovery`, `notes.evidence`, `reconciliation`, `stages[].state` | `explaining`, `warning`, `failure`, `recovery` |
| Rule engine (`playground/checker.ts`) | `RuleHit.status`, `.id`, `.title`, `.finding`, `.explanation`, `.correction`, `.assumptions`, `.used`, `Report.version`, `Report.estimates` | `validating`, `warning`, `failure`, `explaining` |
| Rule data (`architecture-rules.v1.json`) | `version`, thresholds | `validating` copy names the ruleset version |
| Workspace API responses | `GET /health/snapshot`, `/sources`, `/ingest/state`, `/metrics/anomalies`, `/v3/*` `available` flags | `warning`, `failure`, `waiting` |
| Replay (`replay.ts`) | failure class `unavailable | unpublished | integrity | timeout`, manifest date, hash check | `failure`, `explaining` |
| UI state | selection id, pending flags, missing required fields, runtime-required flag | `processing`, `waiting`, `explaining` |
| Static knowledge | display names, units, the explanation strings in `architecture-rules.v1.json` and scenario notes | all states |

If a field is missing, the Lens says it is not measured; it never fills the gap.

## 4. Copy contract

Voice: short, factual, active. Never "I think", "probably", "I've done that". One sentence for the state, one for
the next action. Maximum 48 words visible in the collapsed card. All interpolated values are real tokens; every
number is rendered in the data face.

Examples (all derived from real fields):

- **idle**: "Nothing selected. Pick a station, a record, or a rule finding and I will focus on it."
- **explaining (a stage)**: "Clean is working: 18 accepted, 2 quarantined, 0 pending from 20 received." (from
  `PlaygroundStep.reconciliation`; rendered only when those numbers exist.)
- **explaining (a rule finding)**: "ARCH-001 · Continuous processing without a progress or recovery strategy.
  Checkpointing is off. Enable checkpointing, or commit consumer offsets only after the sink write succeeds."
  (title, finding, correction from the rule JSON.)
- **validating**: "Checking 10 rules (ruleset v1) against the current design. A volume or retention rule stays
  blocked until a rate, size or duration is supplied."
- **processing**: "Reading the recorded run." / "Evaluating the design."
- **waiting**: "Event rate is blank. Enter events per second to evaluate the retention rules." (from
  `parseNumberInput` + the rule's `uses` fields.)
- **warning**: "Required retention uses more than 75% of broker capacity. Add headroom: increase capacity, shorten
  retention, or compress events." (ARCH-004 finding + correction.)
- **failure (replay)**: "The replay artifacts did not match their recorded hashes. Reload from the recorded run;
  this is an integrity failure, not a timeout." (from `replay.ts` classification.)
- **failure (timeout)**: "The replay request timed out before an answer arrived. Retry; the artifacts are not
  reported as corrupt."
- **recovery**: "The source answered again. Catch-up is in progress."

Banned in Lens copy: "I", "we", "AI", "smart", "likely", "probably", "completed" when the operation has not
finished, percentages as confidence, exclamation marks, emoji.

## 5. Dismissal and collapse

- Three dock states: **expanded** (default on first visit to a surface, auto-collapses only when the user
  collapses it), **collapsed** (reticle button only), **dismissed for this route** (persisted in
  `sessionStorage`, not `localStorage`; returns on next route or next reload).
- Collapse control: visible `Collapse` button labelled by `aria-label="Collapse Lens assistant"`; the dock keeps
  the current state glyph so the user can see a warning/failure is active.
- While state is `failure` or `warning`, collapse is allowed and the reticle carries a text badge; dismissing
  never hides an operational banner that the page itself displays.
- No Escape-to-dismiss when focus is inside an input; Escape collapses the card and returns focus to the reticle.

## 6. Keyboard and screen reader

- The dock is a landmark: `<aside aria-label="Lens assistant">` with `role="complementary"`.
- The state text lives in `aria-live="polite"` and `role="status"`; `failure` uses `aria-live="assertive"` and
  `role="alert"` **only on transition into failure**, never repeatedly.
- A state change never moves focus. The reticle is a real `<button>` with an accessible name that includes the
  state word ("Lens: warning", "Lens: idle").
- All actions in the card are buttons reachable in DOM order; the focus ring uses `v2.color.focus.ring`.
- The aperture is `aria-hidden="true"`; state is carried by text and the accessible name, never by geometry alone.
- Under `prefers-reduced-motion: reduce` there is no rotation or breathing; state changes are instant and
  announced.
- Contrast: brass on panel ≥ 4.5:1 (checked by `scripts/design_check.py`), state text on its chip ≥ 4.5:1.

## 7. Cost of operation

$0. No LLM, no network call, no API key, no telemetry. Rendering one Lens state costs one pure function call and
one SVG (≈ 12 DOM nodes). The only dependency is the existing engines. Removing the Lens must never break a
page's functionality: it is a progressive layer over data the page already displays.
