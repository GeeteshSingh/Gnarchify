import { readBounded } from './projection.ts';

export type DataMode = 'live' | 'idle' | 'replay';
export type DataModeSource = 'explicit' | 'derived';
export type IngestState = { dataMode: DataMode; dataModeSource: DataModeSource };

const MODES: DataMode[] = ['live', 'idle', 'replay'];
const SOURCES: DataModeSource[] = ['explicit', 'derived'];

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid ingest state');
  return value as Record<string, unknown>;
}

/** Parse `GET /ingest/state` strictly: the server never returns an unspecified mode. */
export function parseIngestState(value: unknown): IngestState {
  const x = obj(value);
  if (x.schema !== 'livelens.ingest-control/1') throw new Error('Invalid ingest state schema');
  if (typeof x.data_mode !== 'string' || !(MODES as string[]).includes(x.data_mode)) throw new Error('Invalid data mode');
  if (typeof x.data_mode_source !== 'string' || !(SOURCES as string[]).includes(x.data_mode_source)) throw new Error('Invalid data mode source');
  return { dataMode: x.data_mode as DataMode, dataModeSource: x.data_mode_source as DataModeSource };
}

/** Honest banner text; `null` means still checking and `unavailable` means the read failed. */
export function dataModeLabel(state: IngestState | null, unavailable = false): string {
  if (unavailable) return 'DATA MODE · unavailable';
  if (!state) return 'DATA MODE · checking';
  const basis = state.dataModeSource === 'explicit' ? 'operator set' : 'derived from sources';
  return `${state.dataMode.toUpperCase()} · ${basis}`;
}

export async function loadIngestState(signal: AbortSignal): Promise<IngestState> {
  return parseIngestState(await readBounded('/api/ingest/state', signal));
}
