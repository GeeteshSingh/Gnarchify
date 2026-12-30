"""Synchronous, bounded source and Kafka consumer for the Phase B slice."""

import json
import hashlib
import random
import socket
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from confluent_kafka import Consumer, KafkaError, Producer

from livelens import contract, wikimedia

BRONZE = "livelens.bronze.raw.v1"
MAX_FRAME = contract.MAX_PAYLOAD_BYTES
RETRIABLE_DEGRADE_THRESHOLD = 5
CONSUMER_STALE_SECONDS = 30
QUARANTINE_TOPIC = "livelens.quarantine.raw.v1"
MAX_QUARANTINE_RECORDS = 1000


class SourceState:
    """Single-adapter durable acknowledged SSE cursor and rejection count."""

    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("""CREATE TABLE IF NOT EXISTS source_state (
            endpoint TEXT NOT NULL, topic TEXT NOT NULL, cursor TEXT,
            rejected INTEGER NOT NULL DEFAULT 0, last_reason TEXT,
            PRIMARY KEY(endpoint, topic))""")
        columns = {row[1] for row in self.db.execute("PRAGMA table_info(source_state)")}
        for name in ("acknowledged_at", "rejected_at"):
            if name not in columns:
                self.db.execute(f"ALTER TABLE source_state ADD COLUMN {name} TEXT")
        self.db.commit()

    def cursor(self, endpoint, topic):
        row = self.db.execute("SELECT cursor FROM source_state WHERE endpoint=? AND topic=?",
                              (endpoint, topic)).fetchone()
        return row[0] if row else None

    def acknowledge(self, endpoint, topic, cursor):
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with self.db:
            self.db.execute("""INSERT INTO source_state(endpoint, topic, cursor, acknowledged_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(endpoint, topic) DO UPDATE SET cursor=excluded.cursor, acknowledged_at=excluded.acknowledged_at""",
                (endpoint, topic, cursor, now))

    def reject(self, endpoint, topic, reason):
        now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
        with self.db:
            self.db.execute("""INSERT INTO source_state(endpoint, topic, rejected, last_reason, rejected_at) VALUES (?, ?, 1, ?, ?)
                ON CONFLICT(endpoint, topic) DO UPDATE SET rejected=rejected+1, last_reason=excluded.last_reason,
                rejected_at=excluded.rejected_at""", (endpoint, topic, reason, now))

    def close(self):
        self.db.close()


def frames(stream):
    """Yield bounded SSE data bytes and cursor. An incomplete frame is never emitted."""
    data = []
    size = 0
    cursor = None
    while True:
        line = stream.readline(MAX_FRAME + 2)
        if not line:
            return
        size += len(line)
        if size > MAX_FRAME or len(line) > MAX_FRAME:
            raise ValueError("Q_PAYLOAD_TOO_LARGE")
        line = line.rstrip(b"\r\n")
        if not line:
            if data:
                yield b"\n".join(data), cursor
            data, size = [], 0
            continue
        if line.startswith(b":"):
            continue
        field, separator, value = line.partition(b":")
        if separator and value.startswith(b" "):
            value = value[1:]
        if field == b"data":
            data.append(value)
        elif field == b"id" and b"\0" not in value:
            cursor = value.decode("utf-8")
            if len(cursor) > 1024:
                raise ValueError("Q_FIELD_TOO_LARGE")


def send(producer, topic, record, *, from_spool=False):
    if isinstance(record, dict) and record.get("source_id") == contract.UPLOAD_CSV and not from_spool:
        raise RuntimeError("CSV records may only be published from the validated spool")
    findings = contract.validate_record(record)
    if findings:
        raise ValueError(findings[0]["code"])
    result = []
    producer.produce(
        topic, key=record["event_id"].encode("ascii"),
        value=json.dumps(record, ensure_ascii=False, separators=(",", ":")).encode(),
        headers={"schema-version": record["schema_version"], "source-id": record["source_id"]},
        on_delivery=lambda err, msg: result.append(err),
    )
    if producer.flush(30) or not result:
        raise RuntimeError("D_PRODUCE_TIMEOUT")
    if result[0] is not None:
        raise RuntimeError("D_PRODUCE_REJECTED")


def quarantine_record(source_id, reason, raw):
    """Pre-Bronze rejection: a reason code and a digest, never the rejected bytes."""
    return {"schema_version": "1.0", "kind": "pre_bronze_rejection", "source_id": source_id,
            "reason_code": reason, "payload_sha256": hashlib.sha256(raw).hexdigest(),
            "observed_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")}


def source(endpoint, producer, user_agent, *, state, limit=None, topic=BRONZE, retry_delay=time.sleep,
           quarantine_topic=None, source_id=contract.WIKIMEDIA, on_record=None):
    if not user_agent or "\n" in user_agent or "\r" in user_agent:
        raise ValueError("a descriptive operator-contact User-Agent is required")
    instance = str(uuid.uuid4())
    count = 0
    failures = 0
    quarantined = 0
    while True:
        cursor = state.cursor(endpoint, topic)
        headers = {"User-Agent": user_agent, "Accept": "text/event-stream"}
        if cursor:
            headers["Last-Event-ID"] = cursor
        request = Request(endpoint, headers=headers)
        try:
            with urlopen(request, timeout=30) as stream:
                if stream.headers.get_content_type() != "text/event-stream":
                    raise ValueError("unexpected source content type")
                for raw, next_cursor in frames(stream):
                    if not next_cursor or "\r" in next_cursor or "\n" in next_cursor:
                        raise ValueError("Q_SOURCE_SCHEMA_UNKNOWN")
                    try:
                        record = wikimedia.envelope(
                            raw, instance_id=instance, host=socket.gethostname(), sequence=count,
                            cursor=next_cursor, received_at=datetime.now(timezone.utc), endpoint=endpoint,
                        )
                        send(producer, topic, record)
                    except (ValueError, UnicodeError) as exc:
                        reason = str(exc)
                        if reason not in contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"]:
                            reason = "Q_SOURCE_SCHEMA_UNKNOWN"
                        state.reject(endpoint, topic, reason)
                        if quarantine_topic and quarantined < MAX_QUARANTINE_RECORDS:
                            record = quarantine_record(source_id, reason, raw)
                            producer.produce(quarantine_topic, key=record["payload_sha256"].encode("ascii"),
                                             value=json.dumps(record, separators=(",", ":")).encode())
                            quarantined += 1
                        continue
                    state.acknowledge(endpoint, topic, next_cursor)
                    failures = 0
                    count += 1
                    if on_record is not None:
                        on_record()
                    if limit is not None and count >= limit:
                        return count, next_cursor
        except (ValueError, UnicodeError) as exc:
            reason = str(exc)
            if reason not in contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"]:
                reason = "Q_SOURCE_SCHEMA_UNKNOWN"
            state.reject(endpoint, topic, reason)
            raise ValueError("source frame rejected; last acknowledged cursor retained") from None
        except HTTPError as exc:
            if exc.code < 500 and exc.code != 429:
                raise
        except (URLError, TimeoutError, ConnectionError, OSError, HTTPException):
            # A dropped chunked stream (http.client.IncompleteRead) or a half-closed socket is the
            # same event as a reset connection: keep the last acknowledged cursor and reconnect.
            pass
        failures = min(failures + 1, 6)
        retry_delay(min(30.0, 0.5 * 2 ** (failures - 1)) * random.uniform(0.8, 1.0))


def producer(bootstrap):
    return Producer({"bootstrap.servers": bootstrap, "acks": "all", "enable.idempotence": True,
                     "queue.buffering.max.messages": 10, "message.timeout.ms": 30000})


def consumer(bootstrap, group, topic=BRONZE):
    client = Consumer({"bootstrap.servers": bootstrap, "group.id": group,
                       "enable.auto.commit": False, "enable.auto.offset.store": False,
                       "auto.offset.reset": "earliest", "max.poll.interval.ms": 300000})
    client.subscribe([topic])
    return client


def consume_one(client, store, timeout=1.0):
    heartbeat = getattr(store, "consumer_heartbeat", None)
    if heartbeat is not None:
        heartbeat()
    message = client.poll(timeout)
    if message is None:
        return None
    if message.error():
        error = message.error()
        unknown_topic = getattr(KafkaError, "UNKNOWN_TOPIC_OR_PART", None)
        if error.retriable() or (unknown_topic is not None and error.code() == unknown_topic):
            record = getattr(store, "consumer_retriable_error", None)
            if record is not None:
                record(error.code())
            return None
        raise RuntimeError("Kafka consumer error")
    record = None
    try:
        value = message.value()
        record = json.loads(value)
        inserted = None
        for attempt in range(6):
            try:
                inserted = store.apply(record)
                break
            except sqlite3.OperationalError as exc:
                if "locked" not in str(exc).lower() and "busy" not in str(exc).lower():
                    raise
                if attempt == 5:
                    raise RuntimeError("projection database locked; offset not committed") from None
                time.sleep(0.05 * (attempt + 1))
    except (ValueError, TypeError, KeyError, UnicodeDecodeError) as exc:
        reason = str(exc)
        valid_codes = set(contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"])
        if reason not in valid_codes:
            reason = "Q_SCHEMA_INVALID"
        declared = record.get("source_id") if isinstance(record, dict) else None
        source_id = declared if declared in contract.SUPPORTED_SOURCES else "unknown"
        store.quarantine(message.topic(), message.partition(), message.offset(), reason,
                         hashlib.sha256(b"\x00" if message.value() is None else b"\x01" + message.value()).hexdigest(),
                         source=source_id)
        inserted = False
    offsets = client.commit(message=message, asynchronous=False)
    if any(offset.error for offset in offsets):
        raise RuntimeError("Kafka offset commit failed")
    progress = getattr(store, "consumer_progress", None)
    if progress is not None:
        progress()
    return inserted
