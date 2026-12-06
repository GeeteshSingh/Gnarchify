"""Read-only MCP layer for LiveLens (V3).

This package is the whole MCP surface. It exposes exactly the eight tools named in
`docs/MASTER_SPEC.md` section 7 over the Model Context Protocol (JSON-RPC 2.0 on stdio) and
nothing else. Every handler is side-effect free: it issues a single loopback HTTP GET to the
configured LiveLens API base and returns the response as evidence. There is no write, delete,
subprocess, shell or outbound network call in this package; `scripts/check_mcp_static.py`
enforces that from the AST on every CI run.
"""
