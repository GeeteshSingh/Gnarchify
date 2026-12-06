import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildExploreQuery, parseTiers, parsePage, parseSchema, parseDetail, shownRange,
} from '../src/explore.ts';

const tiers = { tiers: [
  { id: 'bronze', label: 'Bronze', semantics: 'raw', row_count: 10, searchable: true, columns: ['event_id'], sources: [{ source: 'wikimedia.recentchange', row_count: 10 }] },
  { id: 'silver', label: 'Silver', semantics: 'dedup', row_count: 4, searchable: true, columns: ['entity_id'], sources: [] },
  { id: 'gold', label: 'Gold', semantics: 'aggregates', row_count: 2, searchable: false, columns: ['minute'], sources: [] },
] };
const page = {
  tier: 'bronze', label: 'Bronze', semantics: 'raw', source: null, from: '2026-12-06T00:00:00.000Z',
  to: '2026-12-06T23:00:00.000Z', q: null, limit: 50, columns: ['event_id', 'source_id'],
  rows: [{ event_id: 'sha256:aa', source_id: 'wikimedia.recentchange' }], total: 1, next_cursor: null, measured_ms: 1.2,
};

test('tier selector query carries the chosen tier', () => {
  assert.match(buildExploreQuery({ tier: 'silver', source: '', from: '', to: '', q: '', cursor: null }), /^\/api\/explore\/silver$/);
  assert.match(buildExploreQuery({ tier: 'gold', source: '', from: '', to: '', q: '', cursor: null }), /^\/api\/explore\/gold$/);
});

test('source selector is encoded into the query', () => {
  assert.equal(buildExploreQuery({ tier: 'bronze', source: 'upload.csv', from: '', to: '', q: '', cursor: null }),
    '/api/explore/bronze?source=upload.csv');
});

test('time range inputs are encoded as from/to', () => {
  const url = buildExploreQuery({ tier: 'bronze', source: '', from: '2026-12-06T00:00:00.000Z', to: '2026-12-06T23:00:00.000Z', q: '', cursor: null });
  assert.match(url, /from=2026-12-06T00%3A00%3A00.000Z/);
  assert.match(url, /to=2026-12-06T23%3A00%3A00.000Z/);
});

test('free-text search and cursor are encoded', () => {
  const url = buildExploreQuery({ tier: 'bronze', source: '', from: '', to: '', q: 'ab cd', cursor: 'abc', limit: 50 });
  assert.match(url, /q=ab\+cd/);
  assert.match(url, /cursor=abc/);
  assert.match(url, /limit=50/);
});

test('pagination shown range tracks the offset', () => {
  assert.deepEqual(shownRange({ ...page, rows: [] }, 0), { start: 0, end: 0 });
  assert.deepEqual(shownRange({ ...page, rows: [{}, {}] }, 50), { start: 51, end: 52 });
});

test('tiers parsing validates ids and counts', () => {
  const parsed = parseTiers(tiers);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[2].searchable, false);
  assert.throws(() => parseTiers({ tiers: [] }));
  assert.throws(() => parseTiers({ ...tiers, tiers: tiers.tiers.map(t => ({ ...t, id: 'platinum' })) }));
});

test('page parsing accepts a valid page and rejects oversized or malformed rows', () => {
  assert.equal(parsePage(page).rows.length, 1);
  assert.throws(() => parsePage({ ...page, limit: 101 }));
  assert.throws(() => parsePage({ ...page, rows: [{ event_id: {} }] }));
  assert.throws(() => parsePage({ ...page, next_cursor: 5 }));
});

test('schema parsing names types and descriptions', () => {
  const parsed = parseSchema({ tier: 'gold', searchable: false, columns: [{ name: 'minute', type: 'text', description: 'Event minute.' }] });
  assert.equal(parsed.columns[0].name, 'minute');
  assert.throws(() => parseSchema({ tier: 'gold', searchable: false, columns: [{ name: 'x' }] }));
});

const detail = {
  tier: 'silver', source: 'usgs.earthquake.summary', event_id: 'sha256:aa', entity_id: 'sha256:bb',
  event_time: '2026-12-07T00:00:00.000Z', ingest_time: '2026-12-07T00:00:01.000Z',
  fields: [{ name: 'place', label: 'Place', type: 'text', value: 'Hawaii' },
    { name: 'alert', label: 'Alert level', type: 'text', value: null }],
};

test('detail parsing accepts bounded sanitised fields and nulls', () => {
  const parsed = parseDetail(detail);
  assert.equal(parsed.fields[0].value, 'Hawaii');
  assert.equal(parsed.fields[1].value, null);
  assert.throws(() => parseDetail({ ...detail, fields: [{ name: 'x', label: 'X', type: 'text', value: {} }] }));
  assert.throws(() => parseDetail({ ...detail, tier: 'platinum' }));
});
