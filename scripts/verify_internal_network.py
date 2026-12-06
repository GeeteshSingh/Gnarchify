"""Probe a disposable Docker internal network using synthetic bytes only."""

import json
import socket
import subprocess
import uuid


IMAGE = "apache/kafka:4.4.0@sha256:833b867a9585a141da455dc2b57431c65cbccb27f11c91f694444cca9f777e0f"


def main():
    name = "livelens-isolation-probe-" + uuid.uuid4().hex
    created = False
    try:
        subprocess.run(["docker", "network", "create", "--internal", "--label", "livelens.isolation.probe=true", name],
                       check=True, capture_output=True, text=True, timeout=20)
        created = True
        result = subprocess.run(["docker", "network", "inspect", name], check=True, capture_output=True, text=True, timeout=20)
        info = json.loads(result.stdout)[0]
        if not info["Internal"]:
            raise RuntimeError("probe network is not internal")
        gateway = info["IPAM"]["Config"][0]["Gateway"]
        with socket.socket() as listener:
            listener.settimeout(3)
            listener.bind((gateway, 0))
            listener.listen(1)
            port = listener.getsockname()[1]
            command = ["docker", "run", "--rm", "--network", name, "--entrypoint", "/bin/bash", IMAGE, "-c",
                       'timeout 5 bash -c \'printf synthetic-canary > "/dev/tcp/$1/$2"\' _ "$1" "$2"',
                       "_", gateway, str(port)]
            run = subprocess.run(command, capture_output=True, text=True, timeout=20)
            try:
                connection, _ = listener.accept()
                with connection:
                    received = connection.recv(64)
            except TimeoutError:
                received = b""
        escaped = received == b"synthetic-canary"
        print(f"internal_network=true gateway_listener_connected={str(escaped).lower()} container_exit={run.returncode}")
        print("scope=synthetic direct connection to host gateway; not a Kafka metadata protocol test")
        print("verdict=insufficient_isolation" if escaped else "verdict=not_proven_safe")
    finally:
        if created:
            result = subprocess.run(["docker", "network", "rm", name], capture_output=True, text=True, timeout=20)
            if result.returncode:
                raise RuntimeError("probe network cleanup failed")


if __name__ == "__main__":
    main()
