# AC-V2-06 data quality: expectations as code, quarantined with reason codes

Date: 2026-12-07 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3.

The suite declares seven named expectations in `scripts/verify_data_quality.py`. Each is a pure
function over one envelope and returns a frozen reason code on failure; duplicates are counted
separately because they are not a quality failure.

Command:

```
python scripts/verify_data_quality.py
```

Injected fixture (expected counts are asserted against the observed counts):

| Expectation | Injected | Observed | Reason code |
|---|---|---|---|
| DQ_SCHEMA_VERSION | 20 | 20 | Q_UNSUPPORTED_SCHEMA_VERSION |
| DQ_REQUIRED_FIELDS | 20 | 20 | Q_MISSING_FIELD |
| DQ_EVENT_TIME | 20 | 20 | Q_EVENT_TIME_INVALID |
| DQ_IDENTITY_MATCHES | 20 | 20 | Q_EVENT_ID_MISMATCH |
| DQ_PAYLOAD | 5 | 5 | Q_PAYLOAD_TOO_LARGE |
| valid / duplicates | 200 / 20 | 200 / 20 | — |

Raw output:

```json
{
  "gate": "AC-V2-06",
  "input": 305,
  "accepted": 200,
  "quarantined": 85,
  "duplicates": 20,
  "reconciles": true,
  "valid_preserved": true,
  "per_expectation": {
    "DQ_EVENT_TIME": 20, "DQ_IDENTITY_MATCHES": 20, "DQ_PAYLOAD": 5,
    "DQ_REQUIRED_FIELDS": 20, "DQ_SCHEMA_VERSION": 20
  },
  "per_reason": {
    "Q_EVENT_ID_MISMATCH": 20, "Q_EVENT_TIME_INVALID": 20, "Q_MISSING_FIELD": 20,
    "Q_PAYLOAD_TOO_LARGE": 5, "Q_UNSUPPORTED_SCHEMA_VERSION": 20
  }
}
```

Result: 305 = 200 accepted + 85 quarantined + 20 duplicates, with every failure carrying a reason
code from the frozen vocabulary and every valid record preserved.
