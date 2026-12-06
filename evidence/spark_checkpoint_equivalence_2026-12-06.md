# AC-V2-02 checkpoint equivalence after `kill -9` — Spark local profile

Date: 2026-12-06 (UTC). Thread: GNAR-21.
Hardware: 8 vCPU, 15.4 GiB RAM, Linux x86_64, NVMe.
Versions: Python 3.12.3, pyspark 4.0.1, OpenJDK 21.0.13.1, Apache Kafka 4.4.0.
Input: the 12,000-record Bronze fixture (11,766 distinct `event_id`s) in
`livelens.bronze.checkpoint.gnar21.v2`.

Command:

```
python scripts/spark_verify.py checkpoint --file ~/.capy/work/gnar21/bronze_fixture_12000.jsonl \
  --topic livelens.bronze.checkpoint.gnar21.v2 --kill-after 25 --stop-after 90
```

Two runs: (a) uninterrupted `availableNow` baseline; (b) a `processingTime` run whose whole process
group is `SIGKILL`ed after 25 s, then restarted on the same checkpoint and output directory until the
topic is drained. Both Gold outputs are compacted with the same deterministic fold and hashed.

Raw output:

```json
{
  "gate": "AC-V2-02",
  "records": 12000,
  "baseline_gold_sha256": "ec87c3e25f7f9e07fd831dc23cec0623d2df784f21b711aeb24391ddfc9ea88f",
  "restart_gold_sha256": "ec87c3e25f7f9e07fd831dc23cec0623d2df784f21b711aeb24391ddfc9ea88f",
  "equal": true,
  "baseline_silver_rows": 11766,
  "restart_silver_rows": 11766,
  "restart_silver_duplicates": 0,
  "killed_at": "2026-12-06T18:59:57.758999+00:00",
  "kill_after_seconds": 25.0,
  "restart_duration_seconds": 102.153
}
```

Result: identical Gold SHA-256 before and after a hard kill and restart, identical Silver row count,
zero duplicates. The restart resumes from the Spark checkpoint (Kafka offsets) plus the driver-side
committed-batch ledger and dedup seen-set; the exactly-once mechanism and its limits are documented
in `docs/DELIVERY_SEMANTICS.md`.
