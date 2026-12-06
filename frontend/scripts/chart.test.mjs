import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnScale, barHeight } from '../src/chart.ts';

// Magnitudes that exercise the old bug where the top tick rounded down below the
// largest value, letting the tallest bar escape the plot rectangle.
const MAGNITUDES = [0, 1, 2, 3, 5, 7, 9, 17, 100, 999, 1000, 1234, 98765, 100000];

for (const max of MAGNITUDES) {
  test(`column scale keeps every bar inside the plot for max ${max}`, () => {
    const { top, ticks } = columnScale(max);
    assert.ok(top >= Math.max(1, max), `top ${top} < max ${max}`);
    assert.equal(ticks[ticks.length - 1], top, 'last tick is the plot top');
    assert.equal(ticks[0], 0, 'axis starts at zero');
    for (const plotH of [100, 174, 260, 400]) {
      for (let value = 0; value <= max; value = Math.max(value + 1, Math.ceil(value * 1.7))) {
        const height = barHeight(value, top, plotH);
        assert.ok(height >= 0, 'bar height is not negative');
        assert.ok(height <= plotH + 1e-9, `bar ${height} exceeds plot ${plotH} for value ${value}`);
      }
    }
  });
}

test('a single tiny window still produces a readable axis', () => {
  const { top, ticks } = columnScale(1);
  assert.equal(top, 1);
  assert.deepEqual(ticks, [0, 1]);
});

test('barHeight clamps non-finite and negative values', () => {
  assert.equal(barHeight(Number.NaN, 10, 100), 0);
  assert.equal(barHeight(-5, 10, 100), 0);
});

test('source and reason humanisation keeps the raw value available', async () => {
  const { sourceName, reasonLabel } = await import('../src/observations.ts');
  assert.equal(sourceName('wikimedia.recentchange'), 'Wikimedia recent changes');
  assert.equal(sourceName('usgs.earthquake.summary'), 'USGS earthquakes');
  assert.equal(sourceName('unknown.source'), 'unknown.source');
  assert.equal(reasonLabel('continuous_arrivals'), 'Continuous arrivals');
  assert.equal(reasonLabel('some_new_code'), 'some new code');
});
