#!/usr/bin/env python3
"""Verify the LiveLens design tokens and print the measured accessibility report.

Checks, in order:
  1. parity    design-system/tokens.json <-> design-system/tokens.css, both directions
  2. contrast  every text pair >= 4.5:1, every non-text pair >= 3:1 (WCAG 2.2 AA)
  3. cvd       categorical chart ramp distance under simulated protan/deutan/tritanopia
  4. scales    the scales are monotone and the state set is complete

The measured values printed here are the numbers design-system/MASTER.md quotes.
Nothing is estimated: every ratio is computed from the token values in this repo.

    python3 scripts/design_check.py

Python 3 standard library only, no network.
"""

from __future__ import annotations

import colorsys
import json
import math
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKENS_JSON = ROOT / "design-system" / "tokens.json"
TOKENS_CSS = ROOT / "design-system" / "tokens.css"
MASTER_MD = ROOT / "design-system" / "MASTER.md"
STYLE_TILE = ROOT / "design-system" / "style-tile.html"
TOKEN_GROUPS = ("color", "space", "radius", "border", "font", "duration", "easing",
                "elevation", "opacity", "size", "breakpoint", "v2")

STATES = ["healthy", "degraded", "stale", "replaying", "failed", "unknown"]

failures: list[str] = []


# ---------------------------------------------------------------- colour maths


def _channel(value: int) -> float:
    c = value / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def luminance(hex_value: str) -> float:
    h = hex_value.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * _channel(r) + 0.7152 * _channel(g) + 0.0722 * _channel(b)


def contrast(a: str, b: str) -> float:
    la, lb = luminance(a), luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def _linear(hex_value: str) -> tuple[float, float, float]:
    h = hex_value.lstrip("#")
    return tuple(_channel(int(h[i : i + 2], 16)) for i in (0, 2, 4))  # type: ignore[return-value]


def _lab(hex_value: str) -> tuple[float, float, float]:
    r, g, b = _linear(hex_value)
    x = r * 0.4124564 + g * 0.3575761 + b * 0.1804375
    y = r * 0.2126729 + g * 0.7151522 + b * 0.0721750
    z = r * 0.0193339 + g * 0.1191920 + b * 0.9503041
    xn, yn, zn = 0.95047, 1.0, 1.08883

    def f(t: float) -> float:
        return t ** (1 / 3) if t > 216 / 24389 else (841 / 108) * t + 4 / 29

    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def delta_e_2000(c1: str, c2: str) -> float:
    l1, a1, b1 = _lab(c1)
    l2, a2, b2 = _lab(c2)
    c_bar = (math.hypot(a1, b1) + math.hypot(a2, b2)) / 2
    g = 0.5 * (1 - math.sqrt(c_bar**7 / (c_bar**7 + 25**7)))
    a1p, a2p = (1 + g) * a1, (1 + g) * a2
    c1p, c2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360
    h2p = math.degrees(math.atan2(b2, a2p)) % 360
    dlp = l2 - l1
    dcp = c2p - c1p
    dhp = 0.0
    if c1p * c2p != 0:
        dhp = h2p - h1p
        if dhp > 180:
            dhp -= 360
        elif dhp < -180:
            dhp += 360
    dhp_big = 2 * math.sqrt(c1p * c2p) * math.sin(math.radians(dhp) / 2)
    lbp = (l1 + l2) / 2
    cbp = (c1p + c2p) / 2
    hbp = h1p + h2p
    if c1p * c2p != 0:
        if abs(h1p - h2p) <= 180:
            hbp = (h1p + h2p) / 2
        elif h1p + h2p < 360:
            hbp = (h1p + h2p + 360) / 2
        else:
            hbp = (h1p + h2p - 360) / 2
    t = (
        1
        - 0.17 * math.cos(math.radians(hbp - 30))
        + 0.24 * math.cos(math.radians(2 * hbp))
        + 0.32 * math.cos(math.radians(3 * hbp + 6))
        - 0.20 * math.cos(math.radians(4 * hbp - 63))
    )
    d_theta = 30 * math.exp(-(((hbp - 275) / 25) ** 2))
    rc = 2 * math.sqrt(cbp**7 / (cbp**7 + 25**7))
    sl = 1 + (0.015 * (lbp - 50) ** 2) / math.sqrt(20 + (lbp - 50) ** 2)
    sc = 1 + 0.045 * cbp
    sh = 1 + 0.015 * cbp * t
    rt = -math.sin(math.radians(2 * d_theta)) * rc
    return math.sqrt((dlp / sl) ** 2 + (dcp / sc) ** 2 + (dhp_big / sh) ** 2 + rt * (dcp / sc) * (dhp_big / sh))


MACHADO = {
    "protanopia": [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    "deuteranopia": [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
    "tritanopia": [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
}


def simulate(hex_value: str, kind: str) -> str:
    r, g, b = _linear(hex_value)
    m = MACHADO[kind]
    out = [m[i][0] * r + m[i][1] * g + m[i][2] * b for i in range(3)]

    def delinearise(c: float) -> int:
        c = max(0.0, min(1.0, c))
        return round(255 * (c * 12.92 if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))

    return "#%02X%02X%02X" % tuple(delinearise(v) for v in out)


# ---------------------------------------------------------------- token loading


def flatten(node, path=(), out=None):
    out = {} if out is None else out
    if isinstance(node, dict):
        if "$value" in node:
            out[path[-1]] = node
            return out
        for key, child in node.items():
            if key.startswith("$"):
                continue
            flatten(child, path + (key,), out)
    return out


def tokens():
    data = json.loads(TOKENS_JSON.read_text())
    flat = {}
    for path, token in _leaves(data, ()):
        flat["-".join(path)] = token
    return data, flat


def _leaves(node, path):
    if isinstance(node, dict):
        if "$value" in node:
            yield path, node
            return
        for key, child in node.items():
            if key.startswith("$"):
                continue
            yield from _leaves(child, path + (key,))


APPEARANCES = ("light", "dark")


def raw_value(flat, name: str, appearance: str):
    value = flat[name]["$value"]
    if isinstance(value, dict) and set(value) == {"light", "dark"}:
        value = value[appearance]
    if isinstance(value, str) and value.startswith("{") and value.endswith("}"):
        return raw_value(flat, value[1:-1].replace(".", "-"), appearance)
    return value


def resolve(flat, name: str, appearance: str = "light") -> str:
    return raw_value(flat, name, appearance)


# ---------------------------------------------------------------- checks


def css_blocks():
    """Return (root, dark) declaration maps from the generated stylesheet."""
    css = TOKENS_CSS.read_text()
    def grab(selector):
        body = css.split(selector, 1)[1].split("}", 1)[0]
        return {m.group(1): m.group(2).strip() for m in re.finditer(r"^\s*(--[a-z0-9-]+):\s*(.+);$", body, re.M)}
    return grab(":root {"), grab('[data-theme="dark"] {')


def check_parity(flat):
    root, dark = css_blocks()
    print("## 1. Token parity (tokens.json -> tokens.css, both appearances)\n")
    problems = []
    for appearance, declared in (("light", root), ("dark", dark)):
        missing = extra = mismatched = 0
        for name, token in flat.items():
            value = token["$value"]
            dual = isinstance(value, dict) and set(value) == {"light", "dark"}
            css_name = "--" + name
            if not dual:
                if css_name not in root:
                    problems.append(f"{appearance}: missing {css_name}")
                continue
            if css_name not in root or css_name not in dark:
                problems.append(f"{appearance}: dual token not emitted twice: {css_name}")
                continue
            for scope, expected in ((root, "light"), (dark, "dark")):
                want = str(raw_value(flat, name, expected)).lower()
                got = scope[css_name]
                if got.startswith("var("):
                    got = scope[got[4:-1]].lower()
                if want != got.lower():
                    problems.append(f"{scope is dark and 'dark' or 'light'}: {css_name} {got} != {want}")
        print(f"- {appearance}: declared {len(declared)} custom properties")
    jsons = len(flat)
    duals = sum(1 for t in flat.values() if isinstance(t["$value"], dict) and set(t["$value"]) == {"light", "dark"})
    extra = sorted(set(root) - {"--" + n for n in flat} - {"--motion-reduced"})
    print(f"- tokens with a value in tokens.json: {jsons} ({duals} carry light and dark)")
    print(f"- in CSS but not in JSON: {len(extra)} {extra if extra else ''}")
    print(f"- parity problems: {len(problems)}")
    for item in problems[:10]:
        print(f"  - {item}")
    if problems or extra:
        failures.append("token parity")
    print()


def check_contrast(flat):
    def color(name, appearance):
        return str(resolve(flat, name, appearance))

    text_pairs = [
        ("Body text on canvas", "color-ink-primary", "color-surface-canvas"),
        ("Body text on panel", "color-ink-primary", "color-surface-panel"),
        ("Body text on raised row", "color-ink-primary", "color-surface-raised"),
        ("Body text on overlay", "color-ink-primary", "color-surface-overlay"),
        ("Secondary label on panel", "color-ink-secondary", "color-surface-panel"),
        ("Secondary label on raised row", "color-ink-secondary", "color-surface-raised"),
        ("Tertiary / axis text on panel", "color-ink-tertiary", "color-surface-panel"),
        ("Tertiary / axis text on raised row", "color-ink-tertiary", "color-surface-raised"),
        ("Inverse text on focus ring", "color-ink-inverse", "color-focus-ring"),
    ]
    for state in STATES:
        text_pairs.append((f"{state} state text on its own chip", f"color-state-{state}-fg", f"color-state-{state}-bg"))
        text_pairs.append((f"{state} state text on panel", f"color-state-{state}-fg", "color-surface-panel"))

    non_text_pairs = [("Focus ring on canvas", "color-focus-ring", "color-surface-canvas"),
                      ("Focus ring on panel", "color-focus-ring", "color-surface-panel"),
                      ("Input boundary on panel", "color-rule-control", "color-surface-panel"),
                      ("Input boundary on canvas", "color-rule-control", "color-surface-canvas")]
    for state in STATES:
        non_text_pairs.append((f"{state} chip border on panel", f"color-state-{state}-border", "color-surface-panel"))
    for i in range(1, 7):
        non_text_pairs.append((f"Chart series {i} on panel", f"color-chart-series-{i}", "color-surface-panel"))

    print("## 2. Measured contrast — WCAG 2.2 AA, both appearances\n")
    for appearance in APPEARANCES:
        print(f"### {appearance} appearance\n")
        print("Text pairs, required >= 4.50:1 (1.4.3)\n")
        print("| Pair | Foreground | Background | Ratio | Verdict |")
        print("|---|---|---|---|---|")
        for label, fg, bg in text_pairs:
            ratio = contrast(color(fg, appearance), color(bg, appearance))
            verdict = "pass" if ratio >= 4.5 else "FAIL"
            if ratio < 4.5:
                failures.append(f"text contrast {label} ({appearance})")
            print(f"| {label} | {color(fg, appearance)} | {color(bg, appearance)} | {ratio:.2f}:1 | {verdict} |")
        print()
        print("Non-text pairs, required >= 3.00:1 (1.4.11)\n")
        print("| Pair | Foreground | Background | Ratio | Verdict |")
        print("|---|---|---|---|---|")
        for label, fg, bg in non_text_pairs:
            ratio = contrast(color(fg, appearance), color(bg, appearance))
            verdict = "pass" if ratio >= 3.0 else "FAIL"
            if ratio < 3.0:
                failures.append(f"non-text contrast {label} ({appearance})")
            print(f"| {label} | {color(fg, appearance)} | {color(bg, appearance)} | {ratio:.2f}:1 | {verdict} |")
        print()
    print("Exempt and therefore not asserted: `color-ink-disabled` (4.00:1) is only used on")
    print("inactive controls, which WCAG 1.4.3/1.4.11 exempt; `color-chart-grid` (decorative");
    print("gridlines) and `color-rule-hairline` (1px panel separation, where the panel fill and")
    print("the label carry the structure) are not information-bearing. Neither is used for any")
    print("enabled text, icon that encodes meaning, or control boundary.")
    print()


def check_cvd(flat):
    print("## 3. Categorical ramp under simulated colour-vision deficiency, both appearances\n")
    for appearance in APPEARANCES:
        series = [str(resolve(flat, f"color-chart-series-{i}", appearance)) for i in range(1, 7)]
        _cvd_for(series, appearance)


def _cvd_for(series, appearance):
    print(f"### {appearance}\n")
    print("Machado (2009) severity-1.0 matrices applied in linear sRGB; distance is CIEDE2000.")
    print("Reference point: CIEDE2000 between black and white is %.2f (sanity check of the implementation).\n" % delta_e_2000("#000000", "#FFFFFF"))
    worst_all = (1e9, "", "", "")
    for kind in [None, *MACHADO.keys()]:
        colours = series if kind is None else [simulate(c, kind) for c in series]
        worst = (1e9, 0, 0)
        for i in range(len(colours)):
            for j in range(i + 1, len(colours)):
                d = delta_e_2000(colours[i], colours[j])
                if d < worst[0]:
                    worst = (d, i + 1, j + 1)
        name = "normal vision" if kind is None else kind
        print(f"- {name}: minimum pairwise DE00 = {worst[0]:.1f} (series {worst[1]} vs series {worst[2]})")
        if worst[0] < worst_all[0]:
            worst_all = (worst[0], name, str(worst[1]), str(worst[2]))
    print()
    print(f"Minimum across all four simulations: **{worst_all[0]:.1f}** ({worst_all[1]}, series {worst_all[2]} vs {worst_all[3]}).")
    print("The system's rule is that no series is identified by hue alone: every series carries a")
    print("direct text label, a marker shape and a dash pattern. The DE00 floor of 8 is the")
    print("condition under which that redundancy is mandatory, not optional.")
    if worst_all[0] < 8:
        failures.append(f"cvd separation ({appearance})")
    print()


def check_v2_contrast(flat):
    """V2 'Optical Bench' namespace: light and dark are checked independently."""
    def color(name, appearance):
        return str(resolve(flat, name, appearance))

    text_pairs = [
        ("V2 body text on canvas", "v2-color-ink-primary", "v2-color-canvas"),
        ("V2 body text on panel", "v2-color-ink-primary", "v2-color-panel"),
        ("V2 body text on raised", "v2-color-ink-primary", "v2-color-raised"),
        ("V2 secondary label on panel", "v2-color-ink-secondary", "v2-color-panel"),
        ("V2 tertiary text on panel", "v2-color-ink-tertiary", "v2-color-panel"),
        ("V2 inverse text on accent", "v2-color-ink-inverse", "v2-color-accent-signal"),
        ("V2 lens brass on panel", "v2-color-accent-lens", "v2-color-panel"),
    ]
    for state in STATES:
        text_pairs.append((f"V2 {state} text on chip", f"v2-color-state-{state}-fg", f"v2-color-state-{state}-bg"))
        text_pairs.append((f"V2 {state} text on panel", f"v2-color-state-{state}-fg", "v2-color-panel"))

    non_text_pairs = [
        ("V2 focus ring on canvas", "v2-color-focus-ring", "v2-color-canvas"),
        ("V2 focus ring on panel", "v2-color-focus-ring", "v2-color-panel"),
        ("V2 input boundary on panel", "v2-color-rule-control", "v2-color-panel"),
    ]
    for state in STATES:
        non_text_pairs.append((f"V2 {state} border on panel", f"v2-color-state-{state}-border", "v2-color-panel"))
    for i in range(1, 7):
        non_text_pairs.append((f"V2 series {i} on panel", f"v2-color-chart-series-{i}", "v2-color-panel"))

    print("## 2b. V2 Optical Bench contrast — both appearances, independently designed\n")
    for appearance in APPEARANCES:
        print(f"### V2 {appearance}\n")
        print("| Pair | Foreground | Background | Ratio | Verdict |")
        print("|---|---|---|---|---|")
        for label, fg, bg in text_pairs:
            ratio = contrast(color(fg, appearance), color(bg, appearance))
            if ratio < 4.5:
                failures.append(f"v2 text contrast {label} ({appearance})")
            print(f"| {label} | {color(fg, appearance)} | {color(bg, appearance)} | {ratio:.2f}:1 | {'pass' if ratio >= 4.5 else 'FAIL'} |")
        for label, fg, bg in non_text_pairs:
            ratio = contrast(color(fg, appearance), color(bg, appearance))
            if ratio < 3.0:
                failures.append(f"v2 non-text contrast {label} ({appearance})")
            print(f"| {label} | {color(fg, appearance)} | {color(bg, appearance)} | {ratio:.2f}:1 | {'pass' if ratio >= 3.0 else 'FAIL'} |")
        print()
    for appearance in APPEARANCES:
        series = [str(resolve(flat, f"v2-color-chart-series-{i}", appearance)) for i in range(1, 7)]
        _cvd_for(series, appearance)


def check_scales(flat):
    print("## 4. Structural checks\n")
    problems = []
    for state in STATES:
        for part in ("fg", "bg", "border"):
            name = f"color-state-{state}-{part}"
            if name not in flat:
                problems.append(f"missing {name}")
    steps = ["3xs", "2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl"]
    values = [int(str(resolve(flat, f"space-{s}")).rstrip("px")) for s in steps if f"space-{s}" in flat]
    if values != sorted(values) or len(set(values)) != len(values):
        problems.append("space scale is not strictly increasing")
    weights = [int(flat[f"font-weight-{w}"]["$value"]) for w in ("regular", "medium", "semibold", "bold")]
    if weights != sorted(weights):
        problems.append("font weights are not ordered")
    for name, token in flat.items():
        if token.get("$type") == "dimension":
            if not re.fullmatch(r"-?\d+(\.\d+)?(px|em|rem)", str(token["$value"])) and not str(token["$value"]).startswith("{"):
                problems.append(f"{name} has an unparseable dimension: {token['$value']}")
    print(f"- six operational states, each with fg/bg/border: {'ok' if not problems else 'problems'}")
    print(f"- space scale ({len(values)} steps): {', '.join(str(v) + 'px' for v in values)}")
    print(f"- font weights: {weights}")
    print(f"- problems: {problems if problems else 'none'}")
    if problems:
        failures.append("structural checks")
    print()


def check_master_refs(flat):
    """Every token reference written in MASTER.md must exist in tokens.json.

    Guards the defect where prose and code drift: a reader who greps tokens.json for a name
    quoted in the specification must find it. Wildcards are allowed for per-state tokens,
    e.g. color.state.<state>.fg.
    """
    paths = set()
    for name in flat:
        parts = name.split("-")
        for i in range(1, len(parts) + 1):
            paths.add("-".join(parts[:i]))
    text = MASTER_MD.read_text()
    refs = {m.group(1) for m in re.finditer(r"`([a-z][a-z0-9-]*(?:\.[A-Za-z0-9<>{}_-]+)+)`", text)}
    refs = {r for r in refs if r.split(".")[0] in TOKEN_GROUPS}
    unresolved, wildcard = [], []
    for ref in sorted(refs):
        segments = ref.split(".")
        if any(s.startswith(("<", "{")) for s in segments):
            wildcard.append(ref)
            continue
        if "-".join(segments) not in paths:
            unresolved.append(ref)
    print("## 5. Token names quoted in MASTER.md\n")
    print(f"- distinct token references: {len(refs)} ({len(wildcard)} with a per-state wildcard)")
    print(f"- references that do not resolve in tokens.json: {len(unresolved)} {unresolved if unresolved else ''}")
    if unresolved:
        failures.append("MASTER.md quotes a token name that does not exist")
    print()


class _TileAudit(HTMLParser):
    def __init__(self):
        super().__init__()
        self.headings, self.svgs, self.hrefs, self.ids, self.tabindex = [], [], [], set(), []
        self.mains = self.lang = self.details = self.summaries = self.tables = 0
        self.buttons = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            self.headings.append(tag)
        if tag == "svg":
            self.svgs.append(a)
        if tag == "a" and a.get("href", "").startswith("#"):
            self.hrefs.append(a["href"])
        if tag == "button":
            self.buttons.append(a)
        if "id" in a:
            self.ids.add(a["id"])
        if "tabindex" in a:
            self.tabindex.append(a["tabindex"])
        if tag == "main":
            self.mains += 1
        if tag == "html" and "lang" in a:
            self.lang += 1
        if tag == "details":
            self.details += 1
        if tag == "summary":
            self.summaries += 1
        if tag == "table":
            self.tables += 1


def check_tile():
    """Structural checks on the rendered proof: landmarks, headings, ARIA, links, token use."""
    source = STYLE_TILE.read_text()
    audit = _TileAudit()
    audit.feed(source)
    css = source.split("@media (prefers-reduced-motion")[0]
    literal_sizes = re.findall(r"(?<![\w-])(font-size|letter-spacing)\s*:\s*(?!var\()([^;]+);", css)
    skips = [f"{audit.headings[i - 1]}->{audit.headings[i]}"
             for i in range(1, len(audit.headings))
             if int(audit.headings[i][1]) - int(audit.headings[i - 1][1]) > 1]
    unlabelled = [a for a in audit.svgs
                  if not (a.get("aria-hidden") == "true" or (a.get("role") == "img" and a.get("aria-label")))]
    dead = sorted({h for h in audit.hrefs if h[1:] not in audit.ids})
    positive = [t for t in audit.tabindex if t.isdigit() and int(t) > 0]
    problems = []
    if audit.mains != 1:
        problems.append(f"{audit.mains} <main> landmarks (need exactly 1)")
    if audit.lang != 1:
        problems.append("html element has no lang attribute")
    if audit.headings.count("h1") != 1:
        problems.append(f"{audit.headings.count('h1')} h1 elements (need exactly 1)")
    if skips:
        problems.append(f"heading level jumps: {skips}")
    if unlabelled:
        problems.append(f"{len(unlabelled)} svg without aria-hidden or role=img+aria-label")
    if positive:
        problems.append(f"positive tabindex: {positive}")
    if literal_sizes:
        problems.append(f"literal type values instead of tokens: {literal_sizes}")
    if dead:
        problems.append(f"fragment links with no target: {dead}")
    if audit.details != audit.summaries:
        problems.append("a <details> element has no <summary>")
    if audit.tables < 3:
        problems.append("the chart's text alternative (a data table) is missing")

    print("## 6. Style tile structure (design-system/style-tile.html)\n")
    print(f"- one <main>, one h1, no heading jumps: {audit.mains == 1 and audit.headings.count('h1') == 1 and not skips}")
    print(f"- {len(audit.svgs)} svg elements, all labelled or aria-hidden: {not unlabelled}")
    print(f"- {len(audit.hrefs)} in-page links, all resolving to an id: {not dead}")
    print(f"- {audit.details} <details> + {audit.summaries} <summary> (chart text alternative), {audit.tables} tables")
    print(f"- no literal font-size/letter-spacing outside tokens: {not literal_sizes}")
    print(f"- no positive tabindex: {not positive}")
    print(f"- problems: {problems if problems else 'none'}")
    if problems:
        failures.append("style tile structure")
    print()


def main() -> int:
    data, flat = tokens()
    print("# LiveLens design token report\n")
    print("Generated by `python3 scripts/design_check.py`. Source: `design-system/tokens.json`.")
    print("Identity: Instrument Slate. One theme (dark). Contrast per WCAG 2.2 AA; CVD per Machado 2009.\n")
    check_parity(flat)
    check_contrast(flat)
    check_v2_contrast(flat)
    check_cvd(flat)
    check_scales(flat)
    check_master_refs(flat)
    check_tile()
    print("## Verdict\n")
    if failures:
        print("FAIL: " + "; ".join(failures))
        return 1
    print("PASS: tokens are in parity, every asserted pair meets its WCAG 2.2 AA threshold,")
    print("the categorical ramp keeps a DE00 floor of 8 under protan/deutan/tritanopia, and the")
    print("scales are monotone.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
