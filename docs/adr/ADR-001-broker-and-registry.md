# ADR-001: Broker and schema registry for V1

Status: **Proposed — implemented and measured on the target machine; merge is the human approval point** (master spec §11).
Date: 2026-12-06. Supersedes: none.

## Context

V1 needs a Kafka-compatible broker (the master spec names it as a V1 requirement, §2) that gives:

- a durable, ordered, replayable log with consumer offsets and consumer groups;
- at-least-once ingestion into Bronze (spec §3.3) with a producer that can retry without duplicating inside a session;
- a schema registry that stores the Bronze envelope schema and can serve it back, versioned;
- quarantine/DLQ topics;
- zero cost, no account, no key, no telemetry;
- OSI-approved licences only, or stop and report;
- a resident footprint inside this machine's real budget: 8 vCPU, 15.7 GiB RAM of which ≈6 GiB is available to the
  project, 228 GB free disk. The broker and registry must leave room for the Python pipeline, the API and a browser.

The registry matters because Apache Kafka ships without one, and the two best-known registries are not Apache-2.0.

## Decision

1. **Broker: Apache Kafka 4.4.0, single node, KRaft mode** (no ZooKeeper). 3 partitions, replication factor 1,
   `min.insync.replicas=1`, a 24 h retention window (configured, not a per-record deadline — see ADR-002/contract §4),
   produce with `acks=all` and `enable.idempotence=true`.
2. **Registry: Apicurio Registry 3.3.6 with KafkaSQL storage**, so the registry's own state lives in the broker's
   `livelens-apicurio-journal` topic and no extra database container is needed.
3. **Client: confluent-kafka-python 2.16.2 (librdkafka 2.16.0)**, Apache-2.0 client, BSD-2-Clause native library.
4. Both containers are digest-pinned, loopback-bound (`127.0.0.1:9092`, `127.0.0.1:8081`), resource-limited and
   healthchecked; see `docker-compose.yml`.

## Versions and image digests

| Component | Version | Image / package | Digest or hash |
|---|---|---|---|
| Kafka broker | 4.4.0 | `apache/kafka:4.4.0` | `sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f` |
| Schema registry | 3.3.6 | `apicurio/apicurio-registry:3.3.6` | `sha256:4374254ba4f4a472a9c2f6e81b734c220b2739d5295de425fc77159056ac72d2` |
| Registry build | 3.3.6, commit `233ccc6` | reported by `/apis/registry/v3/system/info` and `git.properties` | built 2026-11-27T08:35:45Z |
| Python client | 2.16.2 | `confluent-kafka==2.16.2` (wheel `manylinux_2_28_x86_64`) | librdkafka 2.16.0 (`0x2100000`) |
| Registry base image | UBI 10 / OpenJDK 21 runtime | `ubi10/openjdk-21-runtime` labels in the image | distributed by Red Hat for redistribution |

`apache/kafka:4.4.0` is a multi-arch OCI index; the amd64 manifest is
`sha256:76af3d0116abbb33b4cd964af410d4921c33d1f663e7a95d5453a9c35a84869b` and the digest above is the index the compose
file pins.

## Licence evidence (verified, not assumed)

| Component | Licence | Evidence | SHA-256 of the licence text |
|---|---|---|---|
| Apache Kafka 4.4.0 | Apache License 2.0 | `/opt/kafka/LICENSE` inside the pinned image (`docker run --rm --entrypoint sh apache/kafka:4.4.0 -c 'head -5 /opt/kafka/LICENSE; sha256sum /opt/kafka/LICENSE'`) | `aaa8c150285f6e9921b2115858cd9631b52c31a18f4376750b80c6f80d605da7` |
| Apicurio Registry 3.3.6 | Apache License 2.0 | `https://raw.githubusercontent.com/Apicurio/apicurio-registry/3.3.6/LICENSE` (HTTP 200, 11,337 bytes) | `4f8e4225c64a16672e10117944326146d80be2b398a85322bb2dd1a3da2dc73d` |
| confluent-kafka-python 2.16.2 | Apache License 2.0 | project licence, PyPI metadata; wrapper around librdkafka | — |
| librdkafka 2.16.0 | BSD 2-Clause | bundled in the wheel | — |
| (base image) UBI 10 OpenJDK 21 | Red Hat UBI EULA, free to redistribute | image labels `com.redhat.license_terms` | — |
| **Rejected**: Confluent Schema Registry | Confluent Community License | `https://raw.githubusercontent.com/confluentinc/schema-registry/master/LICENSE` (HTTP 200, 250 bytes) | `6a1a5cf2fea4b175fa6d0b4f15aa19455c11a4494402ac81766cbb6cb57ef54d` |
| **Rejected**: Redpanda | Business Source License 1.1 | `https://raw.githubusercontent.com/redpanda-data/redpanda/dev/licenses/bsl.md` (HTTP 200) | `d37362feb9429c4a3ef105ca7351e5271387e8a2fc7f35758649b73cac245431` |
| **Alternative** (Apache-2.0): Karapace | Apache License 2.0 | `https://raw.githubusercontent.com/aiven/karapace/master/LICENSE` (HTTP 200, 11,358 bytes) | `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30` |

Confluent Community License and BSL 1.1 are not OSI-approved, so the two best-known "Kafka + registry" bundles are out
under the project's own rule (stop-and-report on a non-OSI dependency). Apache Kafka + Apicurio is the smallest
all-Apache-2.0 stack that satisfies the requirement.

## Client compatibility (measured, not assumed)

- `confluent-kafka` 2.16.2 (librdkafka 2.16.0) produced 2 × 234 real Wikimedia records and consumed them back from
  broker 4.4.0 with `enable.idempotence=true`, `acks=all`, `enable.auto.commit=false`; no protocol or version errors.
- The registry's own Java client logged `Kafka version: 3.9.2` while talking to the 4.4.0 broker, so a 3.9-era client
  also negotiates successfully.
- Kafka 4.x removed ZooKeeper and the oldest client protocol versions (KIP-896). The pinned client is far above that
  baseline, and this ADR relies on the measured connection rather than on the compatibility statement.

## Measurements on the target machine

Hardware: opstree-Latitude-3410, 8 vCPU, 15.7 GiB RAM (≈6 GiB usable), Ubuntu 24.04.5, Docker 29.1.3 overlay2.
Raw output: `evidence/compose_roundtrip_2026-12-06.md`.

| Measurement | Result |
|---|---|
| Clean boot (`docker compose down -v` → healthy) | Kafka container start → `Kafka Server started` 10.5 s (20:18:07.365 → 20:18:17.816 UTC); registry container starts only once the broker is healthy (20:18:20.3), `KafkaSQL storage bootstrapped in 12.4 s`, JVM ready at 20:19:02 → **both healthy ≈56 s after `up`** |
| Idle RAM | Kafka 338–355 MiB, registry 219–267 MiB → **≈0.61 GiB total** |
| Idle CPU (`docker stats`) | Kafka 1.6–4 % with occasional spike samples (log flush/JMX); registry < 1 % |
| Modest load: 30,000 records in 60 s (500 events/s, ~12× the live feed rate) | Kafka 376–463 MiB RAM, 1.0–1.8 cores; registry 271–283 MiB; **0 produce errors** |
| Container limits enforced | Kafka `mem_limit 1280m`, `cpus 2.0`; registry `mem_limit 768m`, `cpus 1.0` (total ceiling 2 GiB, ~⅓ of the budget) |
| Disk | Images 458 MB (Kafka) + ~330 MB (registry). Broker data is bounded only while the broker runs: 24 h retention on 64 MiB segments with hourly rolls and a 60 s check. A stopped broker deletes nothing, so disk use grows while it is down; 228 GB free was measured, and a disk-full policy is a V2 item |

The stack fits the budget with room to spare, so no smaller alternative is proposed. For the record, the fallback
would have been Kafka alone with the envelope schema validated in-process (no registry service), which loses
"registry-served schema versioning" that V1-10 needs — that trade-off did not have to be taken.

## Alternatives considered

| Option | Why not |
|---|---|
| Confluent Platform (Kafka + Confluent Schema Registry) | Registry is Confluent Community License: not OSI-approved. Stop rule. |
| Redpanda (broker) | BSL 1.1: not OSI-approved. Stop rule. |
| Apache Kafka + Karapace (Apache-2.0 registry) | Licence is fine, but it is a third JVM service and a second Kafka client to configure, and it does not remove a container the way KafkaSQL does. Apicurio was measured working, so Karapace is not carried. |
| Apache Kafka + Apicurio with SQL storage | Needs a Postgres container for no V1 requirement; KafkaSQL makes the broker's log the single durable store. |
| No broker (a file or SQLite queue) | Master spec V1 requires a Kafka-compatible broker; a queue would not demonstrate offset/consumer-group semantics that the delivery-semantics claim rests on. |
| Kafka with ZooKeeper (3.x) | Kafka 4.x is KRaft-only; running an EOL 3.x for ZooKeeper would add a dependency with no benefit. |

## Consequences

- **Durability is single-node.** Replication factor 1 and `min.insync.replicas=1`: a disk loss loses the log. Bronze is
  not reproducible from the source on demand: a replay depends on the feed still serving that window (Wikimedia's
  EventStreams exposes a bounded `since` window and no archive) and on the adapter having recorded its cursor. Neither
  is implemented in V1, so no reproduction claim is made.
- **No authentication, loopback only.** Both ports bind `127.0.0.1`. No SASL/TLS in V1; anything beyond a local demo
  would need it, and that is recorded as a V2 concern, not silently assumed.
- **Registry state is in Kafka.** `livelens-apicurio-journal` and `kafkasql-snapshots` are part of the broker's disk
  budget; deleting the Kafka volume also deletes the registry. Topic retention for those topics must not be reduced.
- **Port 8080 is taken on this machine** by an unrelated container, so the registry is published on `127.0.0.1:8081`.
- **Heap caps are explicit** (`-Xms256m -Xmx512m` broker, `-Xms128m -Xmx384m` registry) so the JVM cannot grow into the
  container limit and get OOM-killed.
- **Upgrades** require stopping the stack and keeping the volume; Kafka's KRaft metadata and Apicurio's journal are both
  version-sensitive, so an upgrade is a drain-and-restart operation with a replay check, not a rolling one.
- **Disk growth** is bounded by topic retention while the broker runs, and by Docker `json-file` log rotation
  (10 MB × 3 per container). Retention is asynchronous and segment-granular, so a burst larger than one segment, or a
  broker that is stopped, can exceed the nominal 24 h footprint.

## Approval

This ADR is the human approval point named in master spec §11 ("broker/registry choice"). It is implemented and
measured; the licence and footprint evidence is above. If the approver prefers an all-Apache-2.0 registry other than
Apicurio (Karapace), only `docker-compose.yml` and this ADR change; the envelope contract and the client code do not.
