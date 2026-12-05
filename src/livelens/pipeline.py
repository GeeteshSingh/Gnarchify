"""Synchronous, bounded source and Kafka consumer for the Phase B slice."""

import json
import hashlib
import socket
import uuid
from datetime import datetime, timezone
from urllib.request import Request, urlopen

from confluent_kafka import Consumer, Producer

from livelens import contract, wikimedia

BRONZE = "livelens.bronze.raw.v1"
MAX_FRAME = contract.MAX_PAYLOAD_BYTES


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


def send(producer, topic, record):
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


def source(endpoint, producer, user_agent, *, limit=None, cursor=None, topic=BRONZE):
    if not user_agent or "\n" in user_agent or "\r" in user_agent:
        raise ValueError("a descriptive operator-contact User-Agent is required")
    headers = {"User-Agent": user_agent, "Accept": "text/event-stream"}
    if cursor:
        headers["Last-Event-ID"] = cursor
    request = Request(endpoint, headers=headers)
    instance = str(uuid.uuid4())
    count = 0
    with urlopen(request, timeout=30) as stream:
        if stream.headers.get_content_type() != "text/event-stream":
            raise ValueError("unexpected source content type")
        for raw, next_cursor in frames(stream):
            record = wikimedia.envelope(
                raw, instance_id=instance, host=socket.gethostname(), sequence=count,
                cursor=next_cursor, received_at=datetime.now(timezone.utc), endpoint=endpoint,
            )
            send(producer, topic, record)
            count += 1
            cursor = next_cursor
            if limit is not None and count >= limit:
                break
    return count, cursor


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
    message = client.poll(timeout)
    if message is None:
        return None
    if message.error():
        raise RuntimeError("Kafka consumer error")
    try:
        record = json.loads(message.value())
        inserted = store.apply(record)
    except (ValueError, TypeError, KeyError, UnicodeDecodeError) as exc:
        reason = str(exc)
        valid_codes = set(contract.SCHEMA["$defs"]["quarantine_reason_code"]["enum"])
        if reason not in valid_codes:
            reason = "Q_SCHEMA_INVALID"
        store.quarantine(message.topic(), message.partition(), message.offset(), reason,
                         hashlib.sha256(message.value()).hexdigest())
        inserted = False
    offsets = client.commit(message=message, asynchronous=False)
    if any(offset.error for offset in offsets):
        raise RuntimeError("Kafka offset commit failed")
    return inserted
