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
