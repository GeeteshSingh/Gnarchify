# HANDOFF — resume here

Read in this order: `STATUS.md` → `docs/BACKLOG.md` → this file → `docs/EVIDENCE.md`. The authoritative requirements are `docs/MASTER_SPEC.md`; where anything else disagrees with it, the spec wins and the disagreement is logged in `docs/CONTRADICTIONS.md`.

## Where the work is

Single git repository at `/home/geeteshsingh/Downloads/Gnarchify`. `master` is the trunk and the development branch. Work never happens on `master` directly: each unit of work gets its own branch and worktree, and the Captain merges the branch into `master` after review.

| Branch pattern | Owner | Work |
|---|---|---|
| `GNAR-4-phase-a` | Data Platform Engineer | Phase A: capability audit, data sources, ADR-001 (Kafka KRaft + Apicurio), compose + round trip, Bronze envelope contract |
| `GNAR-5-detector-adversarial` | QA | One bounded adversarial round on the frozen detector (`b8fb072880a5cc1c`) |
| `GNAR-6-skills` | Security Reviewer | Vet + pin the three approved skills into `.agents/skills/` |

Worktree convention: `git -C /home/geeteshsingh/Downloads/Gnarchify worktree add ~/.capy/work/wt-<CODE> -b <CODE>-<topic> master`. Worktrees share one object store, so a branch committed in a worktree is immediately visible to the Captain for merge; nothing is pushed to a remote.

## Environment facts that save a re-audit

8 CPU, 15.6 GiB RAM with ~7 GiB free on a busy desktop (budget 6 GiB), Docker 29.1.3 + compose 2.40.3, Python 3.12.3 with an externally managed system pip (venvs under `~/.capy/work/venvs`), Node 22.23.1, OpenJDK 21, `gh` authenticated as GeeteshSingh (scopes: repo, workflow, gist, read:org), 228 GB free disk. `stream.wikimedia.org/v2/stream/recentchange` and the USGS GeoJSON feed both answer 200. Details and raw output: `docs/CAPABILITIES.md` and `evidence/capability_audit_*.md`.

The LiveLens project lists no repository on GitHub, so a fresh agent workspace is empty and the repository must be reached by the path above. If CI is added later, the repository has to be created privately and added to the project.

## Order of work

Phase A (contracts and infrastructure) → Phase B (one real Wikimedia source through Kafka → Bronze → Silver → Gold → FastAPI, with evidence) → Phase C (USGS, CSV, DLQ, anomalies, replay, duplicate injection, label-flip invariants) → Phase D (Overview, Source Inspector, Alerts on a design system generated once) → Phase E (tests, CI, audits, fresh-clone compose, benchmarks, failure and recovery evidence, demo). Later-release features (Spark, MCP, LLM, palette, themes, scrubbing, PNG export) stay out until their gate.

## Rules that have already bitten

- Never pass a machine size to a device thread: it creates nothing, silently.
- The detector config hash is frozen at `b8fb072880a5cc1c`; a threshold change needs a new hash, a new dev-run log entry and a regenerated held-out suite.
- Existing evidence files are immutable; new runs get new filenames.
- A claim without a stored command output is not a claim. Write "not run".
