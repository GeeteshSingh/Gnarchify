"""V2 schema-evolution admission: bronze.envelope/1 and the additive /1.1.

The V1 contract (`contract.py`, schema `bronze_envelope.schema.json`) is frozen and stays the
reference. V2 adds a forward-compatible evolution policy used by the V2 evidence paths only:

* A supported record is admitted after validation against its own version's schema.
* An additive change is a new envelope version whose new field is optional. v1.1 adds one
  optional ``producer_region``; v1 records stay valid and v1.1 records keep every v1 identity.
* An unknown version is rejected with ``Q_UNSUPPORTED_SCHEMA_VERSION``.
* A record that fails its version's schema is rejected with the most specific reason code the
  failure supports: ``Q_MISSING_FIELD`` for a missing required property, ``Q_FIELD_TYPE`` for a
  wrong type, ``Q_SCHEMA_INVALID`` otherwise.
* Additive-only fields are dropped before projection: they never enter identity, windows or
  aggregates. Breaking changes (renamed/removed required fields, changed types) are therefore
  never silently accepted.
"""

from __future__ import annotations

import json
import os

import jsonschema

SCHEMA_DIR = os.path.join(os.path.dirname(__file__), "..", "..", "docs", "contracts")
V1 = "bronze.envelope/1"
V1_1 = "bronze.envelope/1.1"
SUPPORTED = {V1: "bronze_envelope.schema.json", V1_1: "bronze_envelope_1_1.schema.json"}

ADDITIVE_FIELDS = {V1_1: ("producer_region",)}


def _load(name: str) -> dict:
    with open(os.path.join(SCHEMA_DIR, name), encoding="utf-8") as fh:
        return json.load(fh)


_VALIDATORS = {
    version: jsonschema.Draft202012Validator(_load(path),
                                             format_checker=jsonschema.Draft202012Validator.FORMAT_CHECKER)
    for version, path in SUPPORTED.items()
}


def admit(record: object) -> tuple[dict | None, str | None]:
    """Return (normalized_record, None) when admitted, or (None, reason_code) when rejected."""
    if not isinstance(record, dict):
        return None, "Q_SCHEMA_INVALID"
    version = record.get("schema_version")
    if version not in SUPPORTED:
        return None, "Q_UNSUPPORTED_SCHEMA_VERSION"
    errors = sorted(_VALIDATORS[version].iter_errors(record), key=lambda e: list(e.absolute_path))
    if errors:
        first = errors[0]
        if first.validator == "required":
            return None, "Q_MISSING_FIELD"
        if first.validator == "type":
            return None, "Q_FIELD_TYPE"
        return None, "Q_SCHEMA_INVALID"
    normalized = {k: v for k, v in record.items() if k not in ADDITIVE_FIELDS.get(version, ())}
    # Downstream projections consume the v1 shape; the version is an envelope detail, and an
    # additive change must not alter identity or aggregates.
    normalized["schema_version"] = V1
    return normalized, None
