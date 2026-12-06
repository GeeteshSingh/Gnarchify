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

test('edgeEndpoints attach exactly on each node border', async () => {
  const { edgeEndpoints } = await import('../src/chart.ts');
  const W = 164, H = 58, halfW = W / 2, halfH = H / 2;
  const horizontal = edgeEndpoints({ x: 100, y: 60 }, { x: 300, y: 60 }, W, H);
  assert.deepEqual(horizontal, { x1: 182, y1: 60, x2: 218, y2: 60 });
  const vertical = edgeEndpoints({ x: 100, y: 100 }, { x: 100, y: 300 }, W, H);
  assert.equal(vertical.x1, 100);
  assert.equal(vertical.y1, 100 + halfH);
  assert.equal(vertical.y2, 300 - halfH);
  // Diagonal: x reaches the border first, so the endpoint sits on the vertical edge.
  const diagonal = edgeEndpoints({ x: 100, y: 100 }, { x: 400, y: 140 }, W, H);
  assert.ok(Math.abs(diagonal.x1 - (100 + halfW)) < 1e-9, `x1 ${diagonal.x1}`);
  assert.ok(Math.abs(diagonal.y1 - (100 + halfW * 40 / 300)) < 1e-9, `y1 ${diagonal.y1}`);
  for (const [a, b] of [[{ x: 0, y: 0 }, { x: 500, y: 500 }], [{ x: 10, y: 80 }, { x: 10, y: 200 }]]) {
    const e = edgeEndpoints(a, b, W, H);
    assert.ok([e.x1, e.y1, e.x2, e.y2].every(Number.isFinite), 'endpoints are finite');
  }
});

test('threshold label never leaves the plot', async () => {
  const { thresholdLabel } = await import('../src/chart.ts');
  const top = 12, bottom = 166;
  for (let y = top; y <= bottom; y += 1) {
    const place = thresholdLabel(y, top, bottom);
    assert.ok(place.y >= top, `label ${place.y} above plot`);
    assert.ok(place.y <= bottom - 2, `label ${place.y} below plot`);
  }
});

test('component kind and id labels are humanised but keep a raw fallback', async () => {
  const { kindLabel } = await import('../src/health.ts');
  assert.equal(kindLabel('broker'), 'Message broker');
  assert.equal(kindLabel('topic'), 'Kafka topic');
  assert.equal(kindLabel('schema_registry'), 'schema registry');
  assert.equal(kindLabel('mystery_kind'), 'mystery kind');
});
