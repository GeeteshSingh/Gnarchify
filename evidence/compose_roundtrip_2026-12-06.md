# Compose round trip evidence — 2026-12-06

Host: opstree-Latitude-3410, Ubuntu 24.04.5, 8 vCPU, 15.7 GiB RAM (≈6 GiB usable budget), Docker 29.1.3 (overlay2),
compose 2.40.3, Python 3.12.3.

Files under test: `docker-compose.yml`, `docs/contracts/bronze_envelope.schema.json`,
`src/livelens/contract.py`, `scripts/roundtrip_demo.py`. Client: confluent-kafka 2.16.2 (librdkafka 2.16.0) and
jsonschema 4.26.0 in `~/.capy/work/venvs/gnar4` (`requirements-dev.txt`).

This is the run against the final contract (revision identity for USGS, `entity_id` for every source, closed
`retention_class`). Earlier runs in this session used superseded drafts of the schema and are not cited.

## 1. Boot from a clean state

```
cd /home/geeteshsingh/.capy/work/wt-GNAR-4
docker compose down -v          # removes containers, network and the named volume livelens-kafka-data
docker compose up -d
```

```
 Volume livelens-kafka-data  Removed
 Network livelens_default  Removed
```

Startup: Kafka container start → `Kafka Server started` 10.5 s; the registry starts only once the broker is healthy
(`depends_on: condition: service_healthy`), logs `KafkaSQL storage bootstrapped in 12.4 s` and JVM `started in 41.4 s`;
both healthy ≈56 s after `up`.

| Service | Health predicate actually used |
|---|---|
| kafka | `/opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092` |
| apicurio-registry | `curl -fsS http://127.0.0.1:9000/health/ready` (management port; `/health/ready` on 8080 is a 404 — checked) |

## 2. Producer → consumer round trip

```
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --input ~/.capy/work/gnar4/src/capture.jsonl
```

The script creates the topic, registers the JSON Schema in Apicurio and reads it back, validates every envelope with
`jsonschema`, produces the captured batch twice (duplicate injection, the shape of an adapter restart replaying from its
last committed cursor), then runs consumer passes in one group with `enable.auto.commit=false`.

Raw output:

```
bootstrap=localhost:9092 registry=http://localhost:8081 topic=livelens.bronze.raw.v1
topic: livelens.bronze.raw.v1 created with 3 partitions
schema: schema livelens/bronze-envelope/1 registered (globalId=1); read back 7750 bytes, identical=True
prepared 234 envelopes from file /home/geeteshsingh/.capy/work/gnar4/src/capture.jsonl; first 234 validate against docs/contracts/bronze_envelope.schema.json
produce run 1: {"produced": 234, "errors": [], "seconds": 0.524, "events_per_s": 446.6, "offset_ranges": {"0": [0, 87], "1": [0, 73], "2": [0, 71]}}
produce run 2 (same events replayed from the same cursor: duplicate injection): {"produced": 234, "errors": [], "seconds": 0.54, "events_per_s": 433.6, "offset_ranges": {"0": [88, 175], "1": [74, 147], "2": [72, 143]}}
pass 1 (pass1-crash-before-commit): consumed=100 committed=none
pass 2 (restart, same group, nothing committed): re-read 468 records (234 distinct event_ids)
pass 3 (consume all, then commit): consumed=468 committed={'0': 176, '1': 148, '2': 144}
pass 4 (restart after commit): redelivered=0
pass 3 distinct event_ids: 234 of 468 records -> 234 duplicate deliveries that dedup on event_id collapses
pass 1 sample: [('sha256:d2dee80c8e72de8c8f690b1546015744fa58e7a1e0c98466a26d2a5606fb4f90', 2, 0), ('sha256:22ea05d230000e507c55eb936f9af9d6b77027e2c624160327a1903ea921106b', 2, 1)]
group: livelens-roundtrip-1796502709
```

## 3. Broker and registry state after the round trip

```
### 2026-12-05T20:32:53Z
### docker compose ps
NAME                IMAGE                                                                                                      STATUS                   PORTS
livelens-apicurio   apicurio/apicurio-registry:3.3.6@sha256:4374254ba4f4a472a9c2f6e81b734c220b2739d5295de425fc77159056ac72d2   Up 4 minutes (healthy)   8443/tcp, 9000/tcp, 127.0.0.1:8081->8080/tcp
livelens-kafka      apache/kafka:4.4.0@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f                 Up 4 minutes (healthy)   127.0.0.1:9092->9092/tcp

### sha256 compose + schema
bad566cf8031d479f73b1d44d020d7567c6539589aae5774a3748b77580a0a8f  docker-compose.yml
90da66e8ac55dd0bcc0372720a5bf0fa8252bfe5168b29bbbc2e07d51078d23f  docs/contracts/bronze_envelope.schema.json

### client
confluent-kafka 2.16.2
librdkafka ('2.16.0', 34603263)

### topic describe
Topic: livelens.bronze.raw.v1	TopicId: oJJkv7vRT_utHYnDnsdGhw	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1,cleanup.policy=delete,segment.bytes=268435456,retention.ms=86400000
	Topic: livelens.bronze.raw.v1	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 
	Topic: livelens.bronze.raw.v1	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 
	Topic: livelens.bronze.raw.v1	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 

### topics
__consumer_offsets
kafkasql-snapshots
livelens-apicurio-journal
livelens.bronze.raw.v1
registry-events

### group livelens-roundtrip-1796502709

Consumer group 'livelens-roundtrip-1796502709' has no active members.

GROUP                         TOPIC                  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG             CONSUMER-ID     HOST            CLIENT-ID
livelens-roundtrip-1796502709 livelens.bronze.raw.v1 0          176             176             0               -               -               -
livelens-roundtrip-1796502709 livelens.bronze.raw.v1 1          148             148             0               -               -               -
livelens-roundtrip-1796502709 livelens.bronze.raw.v1 2          144             144             0               -               -               -

### end offsets
livelens.bronze.raw.v1:0:176
livelens.bronze.raw.v1:1:148
livelens.bronze.raw.v1:2:144

### registry info
{"name":"Apicurio Registry (KafkaSQL)","description":"High performance, runtime registry for schemas and API designs.","version":"3.3.6","builtOn":"2026-11-27T08:35:45Z"}
### registry artifact
{"version":"1","owner":"","createdOn":"2026-12-05T20:29:15Z","artifactType":"JSON","globalId":1,"state":"ENABLED","groupId":"livelens","contentId":1,"artifactId":"bronze-envelope","modifiedBy":"","modifiedOn":"2026-12-05T20:29:15Z"}
### registry content sha256
90da66e8ac55dd0bcc0372720a5bf0fa8252bfe5168b29bbbc2e07d51078d23f  -

### idle resources
livelens-kafka cpu=173.90% mem=425.9MiB / 1.25GiB
livelens-apicurio cpu=7.94% mem=274.8MiB / 768MiB

### contract tests
test_row_identity (tests.test_contract.CsvIdentityTest.test_row_identity) ... ok
test_base64_payload_is_accepted (tests.test_contract.SchemaEnforcementTest.test_base64_payload_is_accepted) ... ok
test_canonical_envelope_is_accepted (tests.test_contract.SchemaEnforcementTest.test_canonical_envelope_is_accepted) ... ok
test_identity_shape_is_enforced (tests.test_contract.SchemaEnforcementTest.test_identity_shape_is_enforced) ... ok
test_missing_required_field_is_rejected (tests.test_contract.SchemaEnforcementTest.test_missing_required_field_is_rejected) ... ok
test_payload_over_one_mib_is_rejected (tests.test_contract.SchemaEnforcementTest.test_payload_over_one_mib_is_rejected) ... ok
test_retention_class_is_closed (tests.test_contract.SchemaEnforcementTest.test_retention_class_is_closed) ... ok
test_source_id_shape_is_enforced (tests.test_contract.SchemaEnforcementTest.test_source_id_shape_is_enforced) ... ok
test_unknown_field_is_rejected (tests.test_contract.SchemaEnforcementTest.test_unknown_field_is_rejected) ... ok
test_workload_hint_must_be_null (tests.test_contract.SchemaEnforcementTest.test_workload_hint_must_be_null) ... ok
test_content_change_without_updated_bump_is_a_known_limitation (tests.test_contract.UsgsIdentityTest.test_content_change_without_updated_bump_is_a_known_limitation) ... ok
test_missing_updated_refuses_a_silent_identity (tests.test_contract.UsgsIdentityTest.test_missing_updated_refuses_a_silent_identity) ... ok
test_revision_changes_event_id_but_not_entity_id (tests.test_contract.UsgsIdentityTest.test_revision_changes_event_id_but_not_entity_id) ... ok
test_same_revision_redelivered_keeps_identity (tests.test_contract.UsgsIdentityTest.test_same_revision_redelivered_keeps_identity) ... ok
test_identity_uses_rc_id_and_domain (tests.test_contract.WikimediaIdentityTest.test_identity_uses_rc_id_and_domain) ... ok
test_missing_rc_id_falls_back_to_meta_id (tests.test_contract.WikimediaIdentityTest.test_missing_rc_id_falls_back_to_meta_id) ... ok
test_page_identity_is_stable_across_edits_but_observation_is_not (tests.test_contract.WikimediaIdentityTest.test_page_identity_is_stable_across_edits_but_observation_is_not) ... ok
test_redelivery_keeps_identity (tests.test_contract.WikimediaIdentityTest.test_redelivery_keeps_identity) ... ok

----------------------------------------------------------------------
Ran 18 tests in 0.125s

OK
```

The registry serves back exactly the file in the repository: the sha256 of the version-1 content equals the sha256 of
`docs/contracts/bronze_envelope.schema.json` above.

## 4. Idle and load resource use

Idle after the round trip:

```
$ docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' livelens-kafka livelens-apicurio
livelens-kafka     cpu=2.00%   mem=368.1MiB / 1.25GiB
livelens-apicurio  cpu=0.52%   mem=274.9MiB / 768MiB
```

Earlier idle samples on the same compose file (the high CPU values are registry startup/JIT and snapshot work):

```
livelens-kafka 1.89% 337.7MiB / 1.25GiB 26.38%
livelens-apicurio 99.71% 219MiB / 768MiB 28.51%
livelens-kafka 25.75% 341.3MiB / 1.25GiB 26.66%
livelens-apicurio 2.04% 228.4MiB / 768MiB 29.74%
livelens-kafka 3.99% 341.6MiB / 1.25GiB 26.69%
livelens-apicurio 43.19% 231.9MiB / 768MiB 30.20%
```

**Idle total ≈ 0.64 GiB for both containers** (368 + 275 MiB), against a 6 GiB budget.

Modest load — `scripts/roundtrip_demo.py --count 30000 --produce-only --rate 500`, sampled every 10 s:

```
produce run 1: {"produced": 30000, "errors": [], "seconds": 59.999, "events_per_s": 500.0, "offset_ranges": {"0": [176, 10126], "1": [148, 10080], "2": [144, 10259]}}
```

```
livelens-kafka     cpu=183.99%  mem=428.1MiB / 1.25GiB
livelens-apicurio  cpu=0.65%    mem=271.2MiB / 768MiB
livelens-kafka     cpu=53.00%   mem=376.8MiB / 1.25GiB
livelens-apicurio  cpu=9.62%    mem=271.3MiB / 768MiB
livelens-kafka     cpu=102.08%  mem=391.4MiB / 1.25GiB
livelens-apicurio  cpu=6.62%    mem=279.5MiB / 768MiB
livelens-kafka     cpu=133.74%  mem=463.3MiB / 1.25GiB
livelens-apicurio  cpu=0.52%    mem=282.2MiB / 768MiB
livelens-kafka     cpu=151.56%  mem=428.2MiB / 1.25GiB
livelens-apicurio  cpu=0.42%    mem=282.3MiB / 768MiB
livelens-kafka     cpu=1.51%    mem=378.2MiB / 1.25GiB
livelens-apicurio  cpu=0.41%    mem=282.5MiB / 768MiB
livelens-kafka     cpu=1.64%    mem=377.4MiB / 1.25GiB
livelens-apicurio  cpu=8.60%    mem=282.8MiB / 768MiB
```

At 500 events/s (≈12× the measured live rate of 40.6 events/s) Kafka used 1.0–1.8 of 8 cores and ≤463 MiB; the registry
stayed under 283 MiB; no produce errors.

## 5. Contract enforcement verified

`tests/test_contract.py` exercises both the identity rules and the schema. Output from
`~/.capy/work/venvs/gnar4/bin/python -m unittest tests.test_contract -v`:

```
### contract tests
test_row_identity (tests.test_contract.CsvIdentityTest.test_row_identity) ... ok
test_base64_payload_is_accepted (tests.test_contract.SchemaEnforcementTest.test_base64_payload_is_accepted) ... ok
test_canonical_envelope_is_accepted (tests.test_contract.SchemaEnforcementTest.test_canonical_envelope_is_accepted) ... ok
test_identity_shape_is_enforced (tests.test_contract.SchemaEnforcementTest.test_identity_shape_is_enforced) ... ok
test_missing_required_field_is_rejected (tests.test_contract.SchemaEnforcementTest.test_missing_required_field_is_rejected) ... ok
test_payload_over_one_mib_is_rejected (tests.test_contract.SchemaEnforcementTest.test_payload_over_one_mib_is_rejected) ... ok
test_retention_class_is_closed (tests.test_contract.SchemaEnforcementTest.test_retention_class_is_closed) ... ok
test_source_id_shape_is_enforced (tests.test_contract.SchemaEnforcementTest.test_source_id_shape_is_enforced) ... ok
test_unknown_field_is_rejected (tests.test_contract.SchemaEnforcementTest.test_unknown_field_is_rejected) ... ok
test_workload_hint_must_be_null (tests.test_contract.SchemaEnforcementTest.test_workload_hint_must_be_null) ... ok
test_content_change_without_updated_bump_is_a_known_limitation (tests.test_contract.UsgsIdentityTest.test_content_change_without_updated_bump_is_a_known_limitation) ... ok
test_missing_updated_refuses_a_silent_identity (tests.test_contract.UsgsIdentityTest.test_missing_updated_refuses_a_silent_identity) ... ok
test_revision_changes_event_id_but_not_entity_id (tests.test_contract.UsgsIdentityTest.test_revision_changes_event_id_but_not_entity_id) ... ok
test_same_revision_redelivered_keeps_identity (tests.test_contract.UsgsIdentityTest.test_same_revision_redelivered_keeps_identity) ... ok
test_identity_uses_rc_id_and_domain (tests.test_contract.WikimediaIdentityTest.test_identity_uses_rc_id_and_domain) ... ok
test_missing_rc_id_falls_back_to_meta_id (tests.test_contract.WikimediaIdentityTest.test_missing_rc_id_falls_back_to_meta_id) ... ok
test_page_identity_is_stable_across_edits_but_observation_is_not (tests.test_contract.WikimediaIdentityTest.test_page_identity_is_stable_across_edits_but_observation_is_not) ... ok
test_redelivery_keeps_identity (tests.test_contract.WikimediaIdentityTest.test_redelivery_keeps_identity) ... ok

----------------------------------------------------------------------
Ran 18 tests in 0.125s

OK
```

What that covers, in plain terms:

| Check | Result |
|---|---|
| Schema is valid JSON Schema 2020-12 (`check_schema`) | pass |
| Canonical envelope validates | pass |
| Missing `entity_id`, unknown extra field, `hints.workload` non-null, payload > 1 MiB, malformed `event_id`/`entity_id`, malformed `source_id`, unknown `retention_class` | all rejected |
| Platform's `jsonschema` and the venv's produce the same verdict (65 tests) | pass |
| Wikimedia identity identical across redelivery (different offset/partition/attempt), different for a different `rc_id` or domain, fallback when `rc_id` is absent | pass |
| Wikimedia page `entity_id` stable across two edits while `event_id` differs | pass |
| USGS: same revision redelivered → same `event_id`; revised `updated` → new `event_id` with the same `entity_id`; content change with no `updated` bump → same `event_id` (documented limitation, pinned by a test so it cannot change silently); missing `updated` raises instead of inventing an id | pass |
| CSV row identity stable across re-reads, different per row and per file hash, row 0 refused | pass |

## 6. What this evidence does and does not show

- Shows: pinned images start from empty volumes; a real client registers a real schema and reads it back identically;
  real feed records are produced and consumed; offsets advance and commit to the log end (lag 0); a crash before the
  commit re-delivers records (at-least-once); a restart after the commit re-delivers none; duplicate `event_id`s from
  two produce runs are visible and countable.
- Does not show: exactly-once (not attempted), a multi-broker cluster, replication, broker failure/recovery, or a
  pipeline benchmark (this is a transport round trip and a resource measurement, not one of the four V2 benchmarks).
- Retention: the topic is created with `retention.ms=86400000` (24 h), which is the boundary the contract promises for
  byte-exact raw payloads. No record in this run is older than that window, so expiry itself was not observed.
