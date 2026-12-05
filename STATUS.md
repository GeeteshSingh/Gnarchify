# STATUS (resume from here)

Updated: 2026-12-06. Version in progress: **V1**. Gate not reached.

## Done and verified (commands run, output stored)
- V1-00 to V1-04: capability audit, skeleton, transport detector, workload detector + tracker + audit log + calibrator, fixtures, eval harness, stress sweep, detector micro-benchmark. 21 unit tests pass.
- V1-04a adversarial round (GNAR-5): written labelling rule (`docs/DETECTOR_LABELLING_RULE.md`, committed before any fixture), 27 fixtures in 8 categories by a separate author, frozen config `b8fb072880a5cc1c` unchanged. 30/30 strict, no confusions, UNKNOWN 10/10 correct, transport invariance proven (SSE = HTTP poll = file tail on one pattern). Margin audit shows the fixtures sit inside the decision regions, so this is a conformance check, not a generalisation claim. 47 unit tests pass. `evidence/detector_adversarial_2026-12-06.md`, `docs/DETECTOR_EVAL.md`.
- V1-20: three skills vetted, two installed and pinned (ui-ux-pro-max, impeccable), ponytail folded into project `AGENTS.md`; see `docs/SKILL_VETTING.md`.
- V1-16a: design system produced once, before any frontend code: `design-system/MASTER.md` (identity, semantic state tokens, data-visualisation rules, three-screen IA, accessibility), `tokens.json`/`tokens.css` (146 tokens, parity-checked both ways), `style-tile.html` (self-contained render). Measured contrast and rendered geometry in `evidence/design_system_2026-12-06.md`. No application code exists yet.
- Planning artefacts: `docs/MASTER_SPEC.md`, `BACKLOG.md`, `RISK_REGISTER.md`, `ACCEPTANCE_CRITERIA.md`, `CONTRADICTIONS.md`, `CAPABILITIES.md`, `EVIDENCE.md`, `adr/ADR-002`.

## Blocked by environment (needs Docker, network or packages)
V1-05 ADR-001 licences and RAM, V1-06 data-source verification, V1-07 compose, V1-09 real captures and real-feed validation, V1-10 schemas and DLQ, V1-13 API, V1-16 dashboard implementation (its design input, V1-16a, is done), V1-18 CI run.

## Executable next, in order
1. V1-11 Silver: parse, validate, dedup on deterministic `event_id`, quarantine (stdlib, unit-testable).
2. V1-12 Gold: windows, anomaly detection (EWMA/MAD) with injected-spike tests.
3. V1-08 adapters (offline parts) against stdlib mock servers, writing Bronze before classification.
4. V1-15 PIPELINE_REPLAY harness with a determinism hash test.

## Decisions awaiting a human
ADR-001 broker and registry choice. The adversarial fixtures are now in (V1-04a) and needed no config change; the open question they raise is the next round's design: labelling rule v2 with labels from producer semantics, plus boundary fixtures at duty 0.25, CV 0.35, burst size 2, spread/period 0.25 and a 900 s period (see `docs/DETECTOR_EVAL.md` section 9).

## Config freeze
Detector config hash `b8fb072880a5cc1c`. Any threshold change needs a new hash, a new dev run log entry, and a regenerated held-out suite.

## Known open issues
- Held-out suite is too easy; calibration not demonstrated.
- The adversarial round's labelling rule states the same cut-offs as the detector, so it could not test the rule itself; boundary fixtures and semantics-based labels are the next round (`docs/DETECTOR_EVAL.md` section 9).
- `periodic-flush-empty-cycles` flaps `UNKNOWN <-> MICRO_BATCH` 8 times before settling correctly; flap policy for decaying schedules needs an ADR, not a threshold edit.
- `ModeTracker` has an unused import (`BATCH`).
- No pytest, no CI; tests run with `python3 -m unittest`.
