# AC-V2-03 schema evolution — additive passes, breaking quarantines (Python + Spark)

Date: 2026-12-07 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0.
Fixture: 300 valid `bronze.envelope/1`, 300 valid `bronze.envelope/1.1` (additive optional
`producer_region`), and 4 breaking records: unknown version, missing required `entity_id`, wrong-typed
`payload.bytes`, v1.1 missing required field. All valid under their own version's schema and under
the frozen contract's CSV identity derivation.

Command:

```
python scripts/verify_schema_evolution.py --topic livelens.bronze.schema.gnar21.v5
```

New contract artefacts: `docs/contracts/bronze_envelope_1_1.schema.json` (v1 plus one optional field)
and `src/livelens/evolution.py` (supported-version admission; additive fields dropped before the
projection; unknown version → `Q_UNSUPPORTED_SCHEMA_VERSION`).

Raw output:

```json
{
  "gate": "AC-V2-03",
  "valid_v1": 300,
  "valid_v1_1": 300,
  "breaking": 4,
  "python": {
    "input": 604, "accepted": 600, "silver_rows": 600, "gold_total": 600,
    "no_restart_loss": true, "reconciles": true,
    "quarantined": {"Q_FIELD_TYPE": 1, "Q_MISSING_FIELD": 2, "Q_UNSUPPORTED_SCHEMA_VERSION": 1}
  },
  "spark": {
    "input": 604, "silver_rows": 600, "silver_distinct": 600,
    "quarantined": {"Q_FIELD_TYPE": 1, "Q_MISSING_FIELD": 2, "Q_UNSUPPORTED_SCHEMA_VERSION": 1},
    "quarantined_total": 4, "reconciles": true, "duration_seconds": 30.499
  }
}
```

Result: both runtimes admit every additive v1.1 record with no restart loss and quarantine exactly
the four breaking records with the same reason codes; 600 + 4 = 604 reconciles on both. The Python
path closes and reopens the Silver projection between the two halves of the input.
