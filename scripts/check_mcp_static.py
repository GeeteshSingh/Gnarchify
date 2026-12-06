#!/usr/bin/env python3
"""Static check: the MCP package is read-only and loopback-only.

Walks `src/livelens/mcp/*.py` and fails if any file can write, delete, spawn a process, run a shell
or open a network connection other than the single guarded loopback GET in `backends.py`.

    python3 scripts/check_mcp_static.py [--package src/livelens/mcp]

Exit codes: 0 clean; 1 a violation was found. AST-only: it never imports or runs the package.
"""

import argparse
import ast
import sys
from pathlib import Path

FORBIDDEN_MODULES = {
    "subprocess", "socket", "ssl", "http", "ftplib", "smtplib", "telnetlib", "xmlrpc",
    "requests", "urllib3", "aiohttp", "multiprocessing", "pty", "ctypes", "importlib", "runpy",
    "shutil", "tempfile",
}
FORBIDDEN_OS = {
    "system", "popen", "remove", "unlink", "rmdir", "mkdir", "makedirs", "rename", "replace",
    "chmod", "chown", "link", "symlink", "truncate", "fork", "forkpty", "execv", "execve", "execvp",
    "execl", "spawnv", "spawnve", "posix_spawn", "posix_spawnp", "write", "kill", "abort",
}
FORBIDDEN_PATHLIB = {"write_text", "write_bytes", "unlink", "rename", "replace", "rmdir",
                     "mkdir", "touch", "symlink_to", "hardlink_to", "open"}
FORBIDDEN_BUILTINS = {"open", "eval", "exec", "compile", "__import__"}
# Only backends.py may import urllib.request/error, and only to open the loopback API.
URLLIB_OK_FILE = "backends.py"


def _module_root(node):
    if isinstance(node, ast.Import):
        return [alias.name.split(".")[0] for alias in node.names]
    if isinstance(node, ast.ImportFrom) and node.module:
        return [node.module.split(".")[0]]
    return []


def _call_name(node):
    func = node.func
    if isinstance(func, ast.Name):
        return func.id, None
    if isinstance(func, ast.Attribute):
        base = func.value
        if isinstance(base, ast.Name):
            return f"{base.id}.{func.attr}", func.attr
        return None, func.attr
    return None, None


def check_file(path):
    source = path.read_text(encoding="utf-8")
    tree = ast.parse(source, filename=str(path))
    violations = []
    is_backends = path.name == URLLIB_OK_FILE

    for node in ast.walk(tree):
        roots = _module_root(node)
        for root in roots:
            if root in FORBIDDEN_MODULES:
                violations.append(f"line {node.lineno}: forbidden import '{root}'")
            if root == "urllib":
                names = [alias.name for alias in getattr(node, "names", [])]
                if any(name in ("request", "error") for name in names) and not is_backends:
                    violations.append(f"line {node.lineno}: urllib.request/error outside backends.py")

        if isinstance(node, ast.Call):
            full, attr = _call_name(node)
            if full is None:
                continue
            if full in FORBIDDEN_BUILTINS or attr in FORBIDDEN_BUILTINS:
                violations.append(f"line {node.lineno}: forbidden call '{full}'")
            if full and full.startswith("os.") and attr in FORBIDDEN_OS:
                violations.append(f"line {node.lineno}: forbidden os call '{full}'")
            if attr in FORBIDDEN_PATHLIB:
                base = node.func.value
                if isinstance(base, ast.Call) and isinstance(base.func, ast.Name) and base.func.id == "Path":
                    violations.append(f"line {node.lineno}: forbidden pathlib write '{attr}'")
            if full == "urllib.request.urlopen" and not is_backends:
                violations.append(f"line {node.lineno}: urlopen outside backends.py")

    if is_backends:
        if not any(isinstance(n, ast.FunctionDef) and n.name == "_is_loopback" for n in ast.walk(tree)):
            violations.append("backends.py is missing the _is_loopback guard")
        if "ip_address" not in source:
            violations.append("backends.py must classify hosts with ip_address")
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                full, _ = _call_name(node)
                if full == "urllib.request.Request":
                    for keyword in node.keywords:
                        if keyword.arg == "method" and isinstance(keyword.value, ast.Constant):
                            if keyword.value.value != "GET":
                                violations.append(
                                    f"line {node.lineno}: Request method must be GET, "
                                    f"got {keyword.value.value!r}")
    return violations


def main(argv=None):
    parser = argparse.ArgumentParser(description="Static read-only / loopback check for the MCP package")
    parser.add_argument("--package", default="src/livelens/mcp")
    args = parser.parse_args(argv)
    package = Path(args.package)
    if not package.is_dir():
        print(f"package not found: {package}", file=sys.stderr)
        return 2
    files = sorted(package.glob("*.py"))
    problems = []
    for path in files:
        for violation in check_file(path):
            problems.append(f"{path}: {violation}")
    print(f"scanned {len(files)} file(s) in {package}")
    if problems:
        print("VIOLATIONS:")
        for problem in problems:
            print(f"  {problem}")
        return 1
    print("clean: no write, delete, subprocess, shell or non-loopback network call")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
