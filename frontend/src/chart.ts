// Pure column-chart geometry so scaling can be tested without a DOM.
// `top` is always a whole multiple of `step` and never below the largest value,
// which keeps the tallest bar inside the plot rectangle.

export type ColumnScale = { step: number; top: number; ticks: number[] };

export function columnScale(max: number, targetTicks = 4): ColumnScale {
  const largest = Number.isFinite(max) && max > 0 ? max : 1;
  const step = Math.max(1, Math.ceil(largest / targetTicks));
  const top = step * Math.ceil(largest / step);
  const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
  return { step, top, ticks };
}

export function barHeight(value: number, top: number, plotHeight: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(plotHeight, (value / top) * plotHeight);
}

export type Point = { x: number; y: number };

/** Where the straight line between two node centres crosses each node's rectangle border. */
export function edgeEndpoints(a: Point, b: Point, width: number, height: number): { x1: number; y1: number; x2: number; y2: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (dx === 0 && dy === 0) return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  const tx = dx === 0 ? Infinity : (width / 2) / Math.abs(dx);
  const ty = dy === 0 ? Infinity : (height / 2) / Math.abs(dy);
  const t = Math.min(tx, ty);
  return { x1: a.x + dx * t, y1: a.y + dy * t, x2: b.x - dx * t, y2: b.y - dy * t };
}

/**
 * Threshold label placement that never leaves the plot or sits in either axis margin.
 * It rides just above the line, then flips below when the line is too near the plot top.
 */
export function thresholdLabel(thresholdY: number, plotTop: number, plotBottom: number): { y: number; below: boolean } {
  const above = thresholdY - 5;
  if (above >= plotTop + 10) return { y: above, below: false };
  const below = thresholdY + 14;
  return { y: Math.min(below, plotBottom - 4), below: true };
}
