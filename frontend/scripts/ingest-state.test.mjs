import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIngestState, dataModeLabel } from '../src/ingestState.ts';

const state = (mode, source) => ({ schema: 'livelens.ingest-control/1', data_mode: mode, data_mode_source: source });

test('live mode is shown from the server, with its basis', () => {
  const parsed = parseIngestState(state('live', 'explicit'));
  assert.equal(parsed.dataMode, 'live');
  assert.equal(dataModeLabel(parsed), 'LIVE · operator set');
});

test('idle mode is shown as idle, never as live or unspecified', () => {
  const parsed = parseIngestState(state('idle', 'derived'));
  assert.equal(parsed.dataMode, 'idle');
  assert.equal(dataModeLabel(parsed), 'IDLE · derived from sources');
});

test('replay mode is shown as replay', () => {
  const parsed = parseIngestState(state('replay', 'explicit'));
  assert.equal(parsed.dataMode, 'replay');
  assert.equal(dataModeLabel(parsed), 'REPLAY · operator set');
});

test('an unavailable mode is stated explicitly instead of defaulted', () => {
  assert.throws(() => parseIngestState({ schema: 'livelens.ingest-control/1' }));
  assert.throws(() => parseIngestState(state('unspecified', 'explicit')));
  assert.throws(() => parseIngestState(state('live', 'assumed')));
  assert.equal(dataModeLabel(null, true), 'DATA MODE · unavailable');
  assert.equal(dataModeLabel(null, false), 'DATA MODE · checking');
});
