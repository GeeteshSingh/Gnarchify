#!/usr/bin/env python3
"""Generate design-system/tokens.css from design-system/tokens.json.

tokens.json is the source of truth (W3C DTCG subset). The CSS file is a pure
projection: one custom property per leaf token, dot path -> dash path, aliases
turned into var() references. scripts/design_check.py verifies the projection
in both directions, so no token can exist in one file and not the other.

    python3 scripts/build_tokens.py            # write tokens.css
    python3 scripts/build_tokens.py --check     # exit 1 if tokens.css is stale

Python 3 standard library only, no network.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKENS_JSON = ROOT / "design-system" / "tokens.json"
TOKENS_CSS = ROOT / "design-system" / "tokens.css"
STYLE_TILE = ROOT / "design-system" / "style-tile.html"
TILE_BEGIN = "/* tokens:begin */"
TILE_END = "/* tokens:end */"


def leaves(node, path=()):
    if isinstance(node, dict):
        if "$value" in node:
            yield path, node
            return
        for key, child in node.items():
            if key.startswith("$"):
                continue
            yield from leaves(child, path + (key,))


def css_name(path):
    return "--" + "-".join(path)


def css_value(token):
    value = token["$value"]
    kind = token.get("$type", "")
    if isinstance(value, str) and value.startswith("{") and value.endswith("}"):
        return "var(" + css_name(tuple(value[1:-1].split("."))) + ")"
    if isinstance(value, list) and kind == "cubicBezier":
        return "cubic-bezier(" + ", ".join(str(round(v, 4)).rstrip("0").rstrip(".") if isinstance(v, float) else str(v) for v in value) + ")"
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (int, float)):
        return str(value)
    return str(value)


def render(data: dict, digest: str) -> str:
    lines = [
        "/* LiveLens design tokens — GENERATED FILE, do not edit.",
        " * Source: design-system/tokens.json (sha256 " + digest + ")",
        " * Rebuild: python3 scripts/build_tokens.py",
        " * Identity: Instrument Slate. One theme (dark). Names match tokens.json exactly. */",
        "",
        ":root {",
    ]
    group = None
    for path, token in leaves(data):
        top = path[0]
        if top != group:
            if group is not None:
                lines.append("")
            lines.append("  /* " + top + " */")
            group = top
        lines.append("  " + css_name(path) + ": " + css_value(token) + ";")
    lines += [
        "",
        "  /* prefers-reduced-motion collapses every duration to the state-change floor. */",
        "  --motion-reduced: 0ms;",
        "}",
        "",
        "@media (prefers-reduced-motion: reduce) {",
        "  :root {",
        "    --duration-micro: 0ms;",
        "    --duration-standard: 0ms;",
        "    --duration-emphasis: 0ms;",
        "    --duration-pulse: 0ms;",
        "  }",
        "}",
        "",
    ]
    return "\n".join(lines)


def inject_tile(template: str, css: str) -> str:
    """Replace the marked token block in the style tile, keeping the page self-contained."""
    head, rest = template.split(TILE_BEGIN, 1)
    _, tail = rest.split(TILE_END, 1)
    return head + TILE_BEGIN + "\n" + css + TILE_END + tail


def main(argv: list[str]) -> int:
    raw = TOKENS_JSON.read_bytes()
    data = json.loads(raw)
    digest = hashlib.sha256(raw).hexdigest()
    css = render(data, digest)
    tile_before = STYLE_TILE.read_text()
    tile = inject_tile(tile_before, css)
    if "--check" in argv:
        stale = []
        if not TOKENS_CSS.exists() or TOKENS_CSS.read_text() != css:
            stale.append("tokens.css")
        if tile != tile_before:
            stale.append("style-tile.html token block")
        if stale:
            print("stale: " + ", ".join(stale) + " — run python3 scripts/build_tokens.py", file=sys.stderr)
            return 1
        print("tokens.css and style-tile.html match tokens.json (" + digest[:12] + ")")
        return 0
    TOKENS_CSS.write_text(css)
    if tile != tile_before:
        STYLE_TILE.write_text(tile)
        print("injected token block into", STYLE_TILE.relative_to(ROOT))
    count = sum(1 for _ in leaves(data))
    print("wrote", TOKENS_CSS.relative_to(ROOT), "with", count, "tokens; tokens.json sha256", digest[:12])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
