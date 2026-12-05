# Compose round trip evidence — 2026-12-06

Host: opstree-Latitude-3410, Ubuntu 24.04.5, 8 vCPU, 15.4 GiB RAM (≈6 GiB usable budget), Docker 29.1.3 (overlay2), compose 2.40.3, Python 3.12.3.

Files under test: `docker-compose.yml` (sha256 in output below), `docs/contracts/bronze_envelope.schema.json`,
`scripts/roundtrip_demo.py`. Client: confluent-kafka 2.16.2 (librdkafka 2.16.0) in `~/.capy/work/venvs/gnar4`.

## 1. Boot from a clean state

```
cd /home/geeteshsingh/.capy/work/wt-GNAR-4
docker compose down -v          # removes containers, network and the named volume livelens-kafka-data
docker compose up -d
```

Real output of the down step:

```
 Volume livelens-kafka-data  Removing
 Volume livelens-kafka-data  Removed
 Network livelens_default  Removed
```

Both containers reached `healthy`. Startup timings: Kafka container started 20:18:07.365 UTC, `Kafka Server started`
at 20:18:17.816 UTC (10.5 s); the registry container started at 20:18:20.340 UTC because it waits for the broker through
`depends_on: condition: service_healthy`, logged `KafkaSQL storage bootstrapped in 12366 ms` and `started in 41.413s`,
so both were healthy ≈56 s after `docker compose up -d`.

Health predicate actually used:

| Service | Command inside the container |
|---|---|
| kafka | `/opt/kafka/bin/kafka-broker-api-versions.sh --bootstrap-server localhost:9092` |
| apicurio-registry | `curl -fsS http://127.0.0.1:9000/health/ready` (management port; `/health/ready` on 8080 is a 404 — checked) |

## 2. Producer → consumer round trip

Command (234 real Wikimedia `recentchange` events captured from the public SSE stream, one JSON object per line):

```
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --input ~/.capy/work/gnar4/src/capture.jsonl
```

The script (a) creates the topic, (b) registers the JSON Schema in Apicurio and reads it back, (c) validates every
envelope against the schema with `jsonschema`, (d) produces twice from the same captured batch (duplicate injection,
the shape of an adapter restart replaying from its last committed cursor), (e) runs four consumer passes in one group
with `enable.auto.commit=false`.

Raw output:

```
bootstrap=localhost:9092 registry=http://localhost:8081 topic=livelens.bronze.raw.v1
topic: livelens.bronze.raw.v1 created with 3 partitions
schema: schema livelens/bronze-envelope/1 registered (globalId=1); read back 5859 bytes, identical=True
prepared 234 envelopes from file /home/geeteshsingh/.capy/work/gnar4/src/capture.jsonl; first 234 validate against docs/contracts/bronze_envelope.schema.json
produce run 1: {"produced": 234, "errors": [], "seconds": 0.569, "events_per_s": 411.2, "offset_ranges": {"0": [0, 87], "1": [0, 73], "2": [0, 71]}}
produce run 2 (same events replayed from the same cursor: duplicate injection): {"produced": 234, "errors": [], "seconds": 1.038, "events_per_s": 225.5, "offset_ranges": {"0": [88, 175], "1": [74, 147], "2": [72, 143]}}
pass 1 (pass1-crash-before-commit): consumed=100 committed=none
pass 2 (restart, same group, nothing committed): re-read 468 records (234 distinct event_ids)
pass 3 (consume all, then commit): consumed=468 committed={'0': 176, '1': 148, '2': 144}
pass 4 (restart after commit): redelivered=0
pass 3 distinct event_ids: 234 of 468 records -> 234 duplicate deliveries that dedup on event_id collapses
pass 1 sample: [('sha256:fb81fb1299e2920ef58bd5c80b755cd28ad6d36b55822456bd5ef2ad696657b6', 0, 0), ('sha256:bfd6d303a25a77357b257bdea8dc5866609e7456fcacfdedfed2fd4a6c0d42d3', 0, 1)]
group: livelens-roundtrip-1796501961
```

## 3. Broker and registry state after the round trip

```
### 2026-12-05T20:20:25Z
### docker compose ps
NAME                IMAGE                                                                                                      STATUS                   PORTS
livelens-apicurio   apicurio/apicurio-registry:3.3.6@sha256:4374254ba4f4a472a9c2f6e81b734c220b2739d5295de425fc77159056ac72d2   Up 2 minutes (healthy)   8443/tcp, 9000/tcp, 127.0.0.1:8081->8080/tcp
livelens-kafka      apache/kafka:4.4.0@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f                 Up 2 minutes (healthy)   127.0.0.1:9092->9092/tcp

### docker compose config --quiet
compose config: valid

### sha256 compose + schema
bad566cf8031d479f73b1d44d020d7567c6539589aae5774a3748b77580a0a8f  docker-compose.yml
aa4f391b22f5b2c4659a192d0a67c51a08dfdcf1f4a4c7d1f0ac9b3265871bdc  docs/contracts/bronze_envelope.schema.json

### client
confluent-kafka 2.16.2
librdkafka ('2.16.0', 34603263)

### topic describe
Topic: livelens.bronze.raw.v1	TopicId: D4rY4a4DTvaK3eNWyUixZw	PartitionCount: 3	ReplicationFactor: 1	Configs: min.insync.replicas=1,cleanup.policy=delete,segment.bytes=268435456,retention.ms=86400000
	Topic: livelens.bronze.raw.v1	Partition: 0	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 
	Topic: livelens.bronze.raw.v1	Partition: 1	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 
	Topic: livelens.bronze.raw.v1	Partition: 2	Leader: 1	Replicas: 1	Isr: 1	Elr: 	LastKnownElr: 

### topics
__consumer_offsets
kafkasql-snapshots
livelens-apicurio-journal
livelens.bronze.raw.v1
registry-events

### group livelens-roundtrip-1796501961

Consumer group 'livelens-roundtrip-1796501961' has no active members.

GROUP                         TOPIC                  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG             CONSUMER-ID     HOST            CLIENT-ID
livelens-roundtrip-1796501961 livelens.bronze.raw.v1 0          176             176             0               -               -               -
livelens-roundtrip-1796501961 livelens.bronze.raw.v1 1          148             148             0               -               -               -
livelens-roundtrip-1796501961 livelens.bronze.raw.v1 2          144             144             0               -               -               -

### end offsets
livelens.bronze.raw.v1:0:176
livelens.bronze.raw.v1:1:148
livelens.bronze.raw.v1:2:144

### registry info
{"name":"Apicurio Registry (KafkaSQL)","description":"High performance, runtime registry for schemas and API designs.","version":"3.3.6","builtOn":"2026-11-27T08:35:45Z"}
### registry artifact
{"version":"1","owner":"","createdOn":"2026-12-05T20:19:17Z","artifactType":"JSON","globalId":1,"state":"ENABLED","groupId":"livelens","contentId":1,"artifactId":"bronze-envelope","modifiedBy":"","modifiedOn":"2026-12-05T20:19:17Z"}
### broker api versions (first)
localhost:9092 (id: 1 rack: null isFenced: false) -> (
	Produce(0): 0 to 13 [usable: 13],

### idle resource sample
livelens-kafka cpu=2.68% mem=354.8MiB / 1.25GiB
livelens-apicurio cpu=0.61% mem=266.5MiB / 768MiB

## 4. Idle resource use

```
$ docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' livelens-kafka livelens-apicurio

Three samples a few seconds apart, idle (no producer or consumer running), taken before the clean-boot re-run:

```
livelens-kafka 1.89% 337.7MiB / 1.25GiB 26.38%
livelens-apicurio 99.71% 219MiB / 768MiB 28.51%
livelens-kafka 25.75% 341.3MiB / 1.25GiB 26.66%
livelens-apicurio 2.04% 228.4MiB / 768MiB 29.74%
livelens-kafka 3.99% 341.6MiB / 1.25GiB 26.69%
livelens-apicurio 43.19% 231.9MiB / 768MiB 30.20%
```

(The 99.71% and 43.19% CPU samples are the registry's startup/JIT and snapshot work, not steady state; the memory
column is the number that matters for the budget.) After the clean boot, the same probe read
`livelens-kafka cpu=2.68% mem=354.8MiB / 1.25GiB` and `livelens-apicurio cpu=0.61% mem=266.5MiB / 768MiB`.

**Idle total ≈ 0.61 GiB for both containers** (354.8 + 266.5 MiB), against a 6 GiB budget.

## 5. Modest load

Command:

```
~/.capy/work/venvs/gnar4/bin/python scripts/roundtrip_demo.py --count 30000 --produce-only --rate 500
# sampled in parallel every 10 s:
docker stats --no-stream --format '{{.Name}} cpu={{.CPUPerc}} mem={{.MemUsage}}' livelens-kafka livelens-apicurio
```

Producer output:

```
prepared 30000 envelopes from synthetic generator; first 1000 validate against docs/contracts/bronze_envelope.schema.json
produce run 1: {"produced": 30000, "errors": [], "seconds": 59.999, "events_per_s": 500.0, "offset_ranges": {"0": [176, 10126], "1": [148, 10080], "2": [144, 10259]}}
produce-only mode: 30000 records at 500.0 events/s
```

Sampled container use during those 60 s (7 samples, one row per service per sample):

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

At 500 events/s (about 12x the measured Wikimedia stream rate of ~40.6 events/s) Kafka used 1.0–1.8 of the 8 cores and
376–463 MiB; the registry did not grow beyond 283 MiB. No produce errors, no backpressure messages.

## 6. What this evidence does and does not show

- Shows: the pinned images start from empty volumes on this machine; a real client registers a real schema, produces
  and consumes real feed records; offsets advance and commit; a crash before the commit re-delivers records (at-least-once);
  a restart after the commit re-delivers none; duplicate `event_id`s are visible and countable.
- Does not show: exactly-once (not attempted), a multi-broker cluster, replication, broker failure/recovery, or a
  pipeline benchmark (this is a transport round trip and a resource measurement, not one of the four V2 benchmarks).
- The topic name, partition count and retention were chosen by `scripts/roundtrip_demo.py` at run time; `docker-compose.yml`
  only sets broker-level defaults.
