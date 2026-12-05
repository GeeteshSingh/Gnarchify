# Risk register

L = likelihood, I = impact (H/M/L). Status is reviewed at every gate.

| ID | Risk | L | I | Mitigation | Early-warning trigger |
|---|---|---|---|---|---|
| R01 | Synthetic ground truth overstates classifier accuracy (held-out scored 100%, which is a warning, not a result) | H | H | Real-feed validation V1-09; boundary stress map published; claims limited to what was measured | Real-feed agreement well below synthetic accuracy |
| R02 | Detector misclassifies real feeds (Wikimedia, USGS, files) | M | H | Same as R01; UNKNOWN is a first-class safe output; manual override audited | Frequent UNKNOWN or flapping on recordings |
| R03 | A classification change causes loss, reconnect storms or duplicates | L | H | Control/data-plane split; V1-14 forced-flip invariant test | Bronze count differs from input count |
| R04 | Broker or registry licence or RAM does not fit a $0, 4 GB target | M | M | ADR-001 with verified licences and measured RAM; fallback broker | Compose stack exceeds memory budget |
| R05 | No free host can run the backend | H | M | DEMO_REPLAY static demo is the default hosted artefact | No verified always-free option |
| R06 | Agent platform lacks independent reviewers, worktrees, Docker or CI | H | M | Capability audit gate; disclose "single-agent review"; automated checks compensate | Probes fail |
| R07 | Agents report results they did not obtain | M | H | Evidence rule: real output stored under `evidence/`; reviewer re-runs a sample; "not run" is a valid status | Evidence file without a reproducing command |
| R08 | Free quota exhausted mid-milestone | H | M | Small tasks; `STATUS.md` checkpoint after every task; resumable from the repo alone | Remaining quota below one task |
| R09 | Upstream terms, rate limits or outages (Wikimedia, USGS) | M | M | Verify terms in V1-06; backoff; recorded captures; DEMO_REPLAY | HTTP 429 or connection resets |
| R10 | Malicious or low-quality skill or package | M | H | At most three skills; vetting protocol; pin versions; project-scoped; lookalike-name check | Skill reads outside the project or makes network calls |
| R11 | Prompt injection through feed content into MCP or an LLM | M | H | Read-only tools, bounded output, payloads treated as data, injection test in V3 | Investigator output changes when a payload contains instructions |
| R12 | Scope creep before the core works | H | H | Versions and gates; deferred list; human approval for new dependencies | Work starts on a later version with an open earlier gate |
| R13 | Spark exceeds RAM on 4 GB | M | M | Optional profile, local mode, small data, measured; skip if limits are exceeded and say so | OOM or swap during the Spark profile |
| R14 | Exactly-once overclaim | M | H | Delivery semantics document; claim only after kill-at-every-stage proof | README says "exactly-once" without a test |
| R15 | UI jank at high event rates | M | M | Render aggregates at a bounded message rate; benchmark 4 | Long tasks above budget |
| R16 | Audit hash chain described as tamper-proof | L | M | Document that it is tamper-evident only with an external anchor | Wording in docs or README |
| R17 | Resume statements not backed by evidence | M | H | Claims ledger; each statement cites an evidence file | Statement with no ledger entry |
| R18 | Secrets or employer data enter the repo | L | H | Public data only; secret scanning in CI; pre-commit check | Scanner hit |
| R19 | Idle/sparse streams (under about 0.1 events/s) labelled UNKNOWN, which users may read as a failure | M | L | Documented by design; surface the reason code in the UI | User confusion in demo |
| R20 | Single-event or very small batches (2 events) are indistinguishable from a slow stream by timing alone | M | L | Documented limit from the stress sweep; manual override path | Poll sources returning one item per poll |
