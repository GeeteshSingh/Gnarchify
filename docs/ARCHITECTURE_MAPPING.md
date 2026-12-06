# Azure / Databricks architecture mapping (V2, documentation only)

Status: mapping of the local design to managed Azure counterparts. **Not deployed.** No Azure
subscription, workspace, cluster, Event Hubs namespace or credential exists for LiveLens; nothing in
this repository creates or contacts one. This document exists so the local choices are portable and
reviewable, not as a deployment claim. Every local claim in this repository is measured on one
machine (`docs/EVIDENCE.md`); the right-hand column is a design counterpart, unmeasured.

## Component by component

| LiveLens (local, V1/V2) | Azure / Databricks counterpart | What carries over | What changes in a deployment |
|---|---|---|---|
| Apache Kafka 4.4.0 (KRaft, `docker-compose.yml`) | **Azure Event Hubs for Kafka** (Kafka protocol endpoint) | Topic names, producer/consumer client code, `acks`, idempotent producer, consumer groups | Partition count and throughput units are managed; offsets and group coordination are Event Hubs', not a broker you operate; retention is a namespace setting |
| Apicurio Registry 3.3.6 (ADR-001) | **Event Hubs Schema Registry** (or Confluent-compatible registry) | Subject naming, schema ids attached to records | Registry API differs; the JSON Schema documents in `docs/contracts/` stay the source of truth |
| Bronze topic `livelens.bronze.raw.v1` | **ADLS Gen2** raw container, optionally Kafka→Delta ingestion | Envelope bytes, `event_id`/`entity_id` determinism (`src/livelens/contract.py`) | Storage is object storage with ACLs; retention becomes lifecycle policy, not `retention.ms` |
| Silver projection (`src/livelens/silver.py`) | **Delta table** `silver.events` | Columns, `event_id` primary key, ingest ordering | Writes become `MERGE`/idempotent upserts; the single-writer SQLite assumption disappears |
| Gold minute aggregates (`minute_counts`, `source_counts`) | **Delta table** `gold.minute_counts` (`source_id`, `minute`, `count`) | Same key and count semantics; the equivalence contract in ADR-005 | Served by **Databricks SQL** / a SQL warehouse instead of reading SQLite |
| Python consumer (`src/livelens/__main__.py consumer`) | **Databricks job** (Python task) or a container on **Container Apps** | The exact consumer loop, retry/quarantine behaviour, `contract.validate_record` | Checkpointing and restarts are the platform's; the process is the same |
| Local Spark profile (`scripts/spark_stream.py`, ADR-005) | **Databricks Structured Streaming** job | Kafka source, `withWatermark` semantics, checkpoint directory, Gold fold | Checkpoints move to `dbfs:`/volume paths; beyond-watermark and dedup state should use Delta `MERGE` instead of the local SQLite seen-set |
| SQLite read API (`src/livelens/api.py`, FastAPI) | **Azure Container Apps** or **App Service** reading Databricks SQL / a serving table | Routes, request budget, read-only contract | The per-process token bucket becomes a managed rate limit (API Management) or is kept per replica |
| React + Vite dashboard (`frontend/`) | **Azure Static Web Apps** | Build output, read-only API client | Build and CDN are managed; no server-side change |
| Detector (`src/livelens/detect/`, frozen hash `b8fb072880a5cc1c`) | **Databricks notebook/job** or the same Python process | Deterministic detector code and config fingerprint | Same code; only the runner is managed |
| SQLite state (`livelens.sqlite3`, override audit) | **Delta / Unity Catalog** tables | Append-only audit schema and hash chain (`docs/OVERRIDE_CONTRACT.md`) | Tamper-evidence needs table ACLs plus the existing chain check |
| Secrets / config (none on the default path) | **Azure Key Vault** + environment configuration | Environment variable contract (`LIVELENS_*`) | Keys live in the vault; the default path stays keyless and works with no LLM |
| Kafka chaos/limits (`docs/DELIVERY_SEMANTICS.md`) | Event Hubs throttling and geo-DR | Delivery semantics statement | Recovery times become platform SLAs, not your measured numbers |
| CI (`.github/workflows/ci.yml`) | Same GitHub Actions, plus **Databricks Asset Bundles** for deploy | The pinned test/audit jobs | A deploy job is added; it is not part of this repository |

## Explicit non-claims

- **Not deployed.** No managed resource has been created, measured or screenshotted.
- The right-hand column is a mapping of interfaces and data contracts, not evidence of performance,
  cost, availability or correctness on Azure.
- Azure-specific limits (Event Hubs throughput units, Delta file sizing, Databricks cluster memory)
  are not measured here and must be benchmarked before any deployment claim.
- The local delivery guarantees in `docs/DELIVERY_SEMANTICS.md` are single-machine statements and do
  not become Azure guarantees by mapping.

## What would move first

1. Bronze to Event Hubs for Kafka with the same envelope bytes; the producer code needs only a
   connection string.
2. Silver + Gold to Delta so the Gold equivalence contract (ADR-005) can be checked against a
   governed table.
3. Spark to Databricks Structured Streaming with a volume checkpoint; the local `foreachBatch`
   routing stays as a reference implementation.
