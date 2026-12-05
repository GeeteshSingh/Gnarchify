# STATUS (resume from here)

Updated: 2026-12-06 (UTC). Version in progress: **V1**. Gate not reached.

## Done and verified (commands run, output stored)
- V1-00: capability audit re-run on the real platform (8 vCPU, 15.7 GiB, Docker, network, GitHub). `docs/CAPABILITIES.md`, `evidence/capability_audit_2026-12-06.md`.
- V1-05: ADR-001 accepted for implementation: Apache Kafka 4.4.0 (KRaft) + Apicurio Registry 3.3.6 (KafkaSQL), both Apache-2.0 with licence hashes, measured at ~0.61 GiB idle / 0.75 GiB at 500 events/s. Approval at merge.
- V1-10 (contract half): Bronze envelope contract and JSON Schema frozen (`docs/contracts/`), with identity rules per source, quarantine reason codes and the at-least-once statement. Adapter and DLQ wiring still TODO.
- V1-07: `docker-compose.yml` (Kafka 4.4.0 + Apicurio 3.3.6, digest-pinned, healthchecked, resource-limited, loopback-bound) boots from empty volumes; a real client registered the envelope schema, produced and consumed 234 real Wikimedia events (2× for duplicate injection) with offset/commit evidence. `evidence/compose_roundtrip_2026-12-06.md`.
- V1-06: Wikimedia SSE, USGS GeoJSON and USGS CSV verified live (status, headers, timings, payload schema, licence, User-Agent, attribution, personal-data fields). `docs/DATA_SOURCES.md`, `evidence/data_sources_2026-12-06.md`.
- V1-01 to V1-04: skeleton, transport detector, workload detector + tracker + audit log + calibrator, fixtures, eval harness, stress sweep, detector micro-benchmark. 21 unit tests pass (sandbox host, 2026-12-05).
- Planning artefacts: `docs/MASTER_SPEC.md`, `BACKLOG.md`, `RISK_REGISTER.md`, `ACCEPTANCE_CRITERIA.md`, `CONTRADICTIONS.md`, `CAPABILITIES.md`, `EVIDENCE.md`, `adr/ADR-002`.

## Blocked by environment
Nothing. The 2026-12-05 blockers (no Docker, no network, no packages) are gone; the remaining work is blocked only by
its own dependencies (see `docs/BACKLOG.md`).

## Executable next, in order
1. V1-11 Silver: parse, validate, dedup on deterministic `event_id`, quarantine (stdlib, unit-testable).
2. V1-12 Gold: windows, anomaly detection (EWMA/MAD) with injected-spike tests.
3. V1-08 adapters (offline parts) against stdlib mock servers, writing Bronze before classification.
4. V1-15 PIPELINE_REPLAY harness with a determinism hash test.

## Decisions awaiting a human
- ADR-001 approval at merge (Kafka 4.4.0 KRaft + Apicurio 3.3.6, both Apache-2.0, measured footprint).
ADR-001 broker and registry choice; whether to treat the held-out 100% as grounds to add harder fixtures before V1-09 (recommended: yes, add adversarial fixtures first, with a new config hash and a regenerated held-out suite if thresholds change).

## Config freeze
Detector config hash `b8fb072880a5cc1c`. Any threshold change needs a new hash, a new dev run log entry, and a regenerated held-out suite.

## Known open issues
- Held-out suite is too easy; calibration not demonstrated.
- `ModeTracker` has an unused import (`BATCH`).
- No pytest, no CI; tests run with `python3 -m unittest`.
