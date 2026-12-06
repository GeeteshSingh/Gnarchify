"""Serve verified replay artifacts as fixed bytes on loopback; no analytics backend."""

import argparse
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from livelens import demo_replay
from verify_demo_replay import read_files


class BoundedHTTPServer(HTTPServer):
    request_queue_size = 8

    def get_request(self):
        connection, address = super().get_request()
        connection.settimeout(5)
        return connection, address


def make_handler(files, clock=time.monotonic):
    budget = {"tokens": 120.0, "last": clock()}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            now = clock()
            budget["tokens"] = min(120.0, budget["tokens"] + max(0, now - budget["last"]) * 2.0)
            budget["last"] = now
            if budget["tokens"] < 1:
                self.send_response(429)
                self.send_header("Retry-After", "1")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            budget["tokens"] -= 1
            name = self.path.removeprefix("/")
            if self.path != "/" + name or name not in files:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            body = files[name]
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):
            pass

    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", required=True)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--allow-unpublished", action="store_true",
                        help="answer 404 for every artifact instead of refusing to start; the "
                             "dashboard then reports 'artifacts not published' instead of an "
                             "unreachable endpoint")
    args = parser.parse_args()
    files = {}
    if args.allow_unpublished:
        try:
            files = read_files(Path(args.directory))
            demo_replay.verify(files)
        except (ValueError, OSError):
            files = {}
    else:
        files = read_files(Path(args.directory))
        demo_replay.verify(files)
    Handler = make_handler(files)
    server = BoundedHTTPServer(("127.0.0.1", args.port), Handler)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
