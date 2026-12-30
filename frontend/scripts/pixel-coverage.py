#!/usr/bin/env python3
"""Measure painted pixel coverage inside a rectangle of a PNG screenshot.

    python3 pixel-coverage.py shot.png x y w h [threshold]

Prints a JSON object with the fraction of sampled pixels that differ from the top-left
corner of the rectangle by more than `threshold` (sum of absolute RGB deltas). Used by
phase2a-harness.mjs to prove the WebGL canvas actually painted something.
"""
import json
import sys

from PIL import Image


def main() -> int:
    path = sys.argv[1]
    x, y, w, h = (int(v) for v in sys.argv[2:6])
    threshold = int(sys.argv[6]) if len(sys.argv) > 6 else 36
    img = Image.open(path).convert("RGB")
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(img.width, x0 + w), min(img.height, y0 + h)
    if x1 <= x0 or y1 <= y0:
        print(json.dumps({"error": "empty region", "width": img.width, "height": img.height}))
        return 2
    crop = img.crop((x0, y0, x1, y1))
    px = crop.load()
    r0, g0, b0 = px[0, 0]
    total = 0
    painted = 0
    step = max(1, min(crop.width, crop.height) // 120)
    for yy in range(0, crop.height, step):
        for xx in range(0, crop.width, step):
            r, g, b = px[xx, yy]
            total += 1
            if abs(r - r0) + abs(g - g0) + abs(b - b0) > threshold:
                painted += 1
    print(json.dumps({"coverage": round(painted / total, 4) if total else 0, "samples": total, "region": [x0, y0, x1 - x0, y1 - y0]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
