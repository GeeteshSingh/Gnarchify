# COST LEDGER

Policy: additional monetary budget is permanently **$0**. No purchases, subscriptions, paid inference, payment details, metered services or paid fallbacks. Where a service requires payment, the feature is redesigned around a free alternative or documented as deferred (see `docs/COST_LEDGER.md` "Deferred for cost" below).

Inference runs on Capy API routes. Every thread is currently billed at $0.00 (`particle/particle-1`, route `no_charge`); the finite resource is **tokens**, not dollars, so this ledger tracks both.

## Monetary spend

| Date | Item | Amount | Notes |
|---|---|---|---|
| 2026-12-06 | Third-party services | $0.00 | none purchased, none trialled on a card |
| 2026-12-06 | Docker images | $0.00 | Apache Kafka (Apache-2.0), Apicurio (Apache-2.0), pulled from Docker Hub |
| 2026-12-06 | Data sources | $0.00 | Wikimedia EventStreams, USGS GeoJSON, both free and keyless |
| 2026-12-06 | Hosting | $0.00 | local Docker Compose only; no cloud account created |
| 2026-12-06 | GitHub | $0.00 | existing free plan, no new purchase; no public publication |

Running total: **$0.00**.

## Inference tokens

Snapshot 2026-12-05T20:10Z. Figures are Capy-reported for the whole thread tree (own + subagents). Update when a milestone closes, not per turn.

| Thread | Role | Turns | Tokens | Charged |
|---|---|---|---|---|
| GNAR-2 | Captain | — | — | $0.00 |
| GNAR-4 | Data Platform Engineer (Phase A) | 46 | 2,916,290 | $0.00 |
| GNAR-5 | QA / adversarial detector | 76 | 5,693,116 | $0.00 |
| GNAR-6 | Security Reviewer (skill vetting) | 29 | 1,430,803 | $0.00 |

## Token discipline in force

Least capable model that fits the task; no more than three active threads unless tasks are genuinely independent; deterministic scripts for repetitive work; contracts and file references shared instead of full sources; evidence kept in repository files instead of agent context; no repeated architecture discussions; no duplicate planning documents; skills loaded only for the task that needs them and never re-invoked for an unchanged decision.

## Deferred for cost

None yet. Any hosting step that would need a paid tier becomes DEMO_REPLAY from verified replay output (spec section 1.1).
