"""stdio entry point for the read-only LiveLens MCP server.

    PYTHONPATH=src LIVELENS_API_BASE=http://127.0.0.1:8000 python -m livelens.mcp.server

One JSON-RPC message per line on stdin, one response per line on stdout. Diagnostics go to stderr so
the protocol stream stays clean. The backend is the loopback API; a fixture backend can be injected
for tests but the process never opens a write, subprocess or non-loopback socket.
"""

import json
import sys

from livelens.mcp.backends import ApiBackend
from livelens.mcp.protocol import handle


def serve(backend, stdin=None, stdout=None, stderr=None):
    stdin = stdin or sys.stdin
    stdout = stdout or sys.stdout
    stderr = stderr or sys.stderr
    for line in stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            stderr.write("livelens-mcp: dropping a line that is not JSON\n")
            continue
        response = handle(message, backend)
        if response is not None:
            stdout.write(json.dumps(response, ensure_ascii=False) + "\n")
            stdout.flush()
    return 0


def main(argv=None):
    try:
        backend = ApiBackend()
    except Exception as error:  # configuration failure must be loud, never a silent default
        sys.stderr.write(f"livelens-mcp: cannot start: {error}\n")
        return 2
    return serve(backend)


if __name__ == "__main__":
    raise SystemExit(main())
