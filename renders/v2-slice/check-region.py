#!/usr/bin/env python3
"""Fraction of non-background pixels inside a screenshot region (proves geometry painted)."""
import json
import sys

try:
    from PIL import Image
except Exception as exc:  # pragma: no cover
    print(json.dumps({"error": str(exc)}))
    sys.exit(0)

img = Image.open(sys.argv[1]).convert("RGB")
x, y, w, h = (int(float(v)) for v in sys.argv[2:6])
x0, y0 = max(0, x), max(0, y)
x1, y1 = min(img.width, x + w), min(img.height, y + h)
if x1 <= x0 or y1 <= y0:
    print(json.dumps({"nonbg": 0, "colors": 0, "reason": "region outside image"}))
    sys.exit(0)
crop = img.crop((x0, y0, x1, y1))
cols = crop.getcolors(maxcolors=4_000_000) or []
cols.sort(reverse=True)
total = crop.width * crop.height
bg = cols[0][0] if cols else total
# count everything that is not the dominant background colour
nonbg = total - bg
print(json.dumps({"nonbg": round(nonbg / total, 4), "colors": len(cols)}))
