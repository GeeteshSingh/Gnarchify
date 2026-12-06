# CSV isolation probe, 2026-12-06

Environment: paired Linux x86_64 device; Docker Server 29.1.3; existing
`apache/kafka:4.4.0` image pinned by digest
`sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f`.
Output below is copied verbatim from the one recorded command execution; the probe was not
repeated after the Captain requested that it not be repeated.

```text
$ cd ~/.capy/work/wt-GNAR-11 && ~/.capy/work/venvs/gnar4/bin/python scripts/verify_internal_network.py
internal_network=true gateway_listener_connected=true container_exit=0
scope=synthetic direct connection to host gateway; not a Kafka metadata protocol test
verdict=insufficient_isolation
```

Exit status: 0. The script creates and removes its own uniquely named internal Docker network
and sends only a synthetic canary to a temporary host-gateway listener. The direct gateway
connection demonstrates an escape path for this design; it does not simulate Kafka metadata,
establish a general Docker security property, or prove anything about a different host setup.
