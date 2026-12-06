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

Snapshot 2026-12-06T06:20Z, read from the Capy thread API (`tools.thread.get` per thread), covering
the GNAR crew threads that have run. Tokens are the whole thread tree; `priced` is Capy's rate for
the route, `charged` is what the organization paid.

| Thread | Role | Turns | Tokens | Priced | Charged |
|---|---|---|---|---|---|
| GNAR-2 | Captain | 514 | 111,486,651 | $2.46 | $0.00 |
| GNAR-4 | Data Platform Engineer (Phase A) | 306 | 65,799,444 | $0.00 | $0.00 |
| GNAR-5 | QA / adversarial detector | 114 | 10,019,255 | $0.00 | $0.00 |
| GNAR-6 | Security Reviewer (skill vetting) | 75 | 5,862,392 | $0.00 | $0.00 |
| GNAR-11 | Streaming + backend (Phase B/C) | 767 | 161,184,563 | $7.27 | $0.00 |
| GNAR-12 | Frontend engineer (Phase D) | 634 | 128,599,827 | $2.00 | $0.00 |
| GNAR-13 | CSV boundary investigation | 27 | 1,399,498 | $0.00 | $0.00 |
| GNAR-14 | Release documentation (this thread) | 226 | 40,842,946 | $0.00 | $0.00 |
| GNAR-15 | DevOps: CI, secret scan, 4 GiB run | 309 | 53,612,245 | $0.00 | $0.00 |
| GNAR-16 | Real-feed captures (V1-09) | 242 | 51,314,310 | $0.00 | $0.00 |
| GNAR-17 | Visual review pack | 136 | 16,492,513 | $0.00 | $0.00 |
| **Total** | | **3,350** | **646,613,644** | **$11.73** | **$0.00** |

The priced column is a list price, not a bill: every route was `no_charge` and the charged total is
$0.00. Tokens are the finite resource, so they are tracked; dollars are not. Figures for an active
thread are a point-in-time read and move as it works.

## Token discipline in force

Least capable model that fits the task; no more than three active threads unless tasks are genuinely independent; deterministic scripts for repetitive work; contracts and file references shared instead of full sources; evidence kept in repository files instead of agent context; no repeated architecture discussions; no duplicate planning documents; skills loaded only for the task that needs them and never re-invoked for an unchanged decision.

## Deferred for cost

None yet. Any hosting step that would need a paid tier becomes DEMO_REPLAY from verified replay output (spec section 1.1).
