import { readBounded } from './projection.ts';

export const sources = ['wikimedia.recentchange', 'usgs.earthquake.summary', 'upload.csv'] as const;
export type SourceId = typeof sources[number];

const SOURCE_NAMES: Record<SourceId, string> = {
  'wikimedia.recentchange': 'Wikimedia recent changes',
  'usgs.earthquake.summary': 'USGS earthquakes',
  'upload.csv': 'CSV upload',
};
export function sourceName(id: string): string {
  return SOURCE_NAMES[id as SourceId] ?? id;
}

const REASON_LABELS: Record<string, string> = {
  bounded_complete: 'Bounded payload arrived complete',
  insufficient_events: 'Too few events to classify',
  idle: 'No recent arrivals',
  periodic_bursts: 'Periodic bursts',
  scheduled_bursts: 'Scheduled bursts',
  irregular_bursts: 'Irregular bursts',
  burst_structure_unconfirmed: 'Burst structure unconfirmed',
  continuous_arrivals: 'Continuous arrivals',
  sparse_or_slow: 'Sparse or slow arrivals',
};
export function reasonLabel(reason: string): string {
  return REASON_LABELS[reason] ?? reason.replaceAll('_', ' ');
}
type Classification = { label: string; score: number; reason: string; evaluatedAt: string; sampleSize: number };
type AnomalyWindow = { minute: string; count: number; status: string; score: number | null; isAnomaly: boolean | null };
type Usgs = { status: 'unknown'; checkedAt: string } | { status: 'observed'; checkedAt: string; attempts: number; completed: number; uncertain: number; potential: number; inFlight: boolean; countersSince: string | null };
function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response');
  return value as Record<string, unknown>;
}
function integer(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Invalid count');
  return value;
}
function time(value: unknown): string {
  if (typeof value !== 'string' || value.length > 40 || !Number.isFinite(Date.parse(value))) throw new Error('Invalid time');
  return value;
}
export function parseClassification(value: unknown, source: SourceId): Classification {
  const x = obj(value);
  if (x.source !== source || x.classification_kind !== 'instantaneous_sample' || x.stability !== 'not_established' || x.confidence_basis !== 'uncalibrated heuristic; not a probability' || x.observation_basis !== 'deduplicated Silver ingest timestamps' || typeof x.label !== 'string' || !['UNKNOWN', 'STREAMING', 'MICRO_BATCH', 'BATCH'].includes(x.label) || typeof x.reason !== 'string' || x.reason.length > 128 || typeof x.raw_confidence !== 'number' || !Number.isFinite(x.raw_confidence) || x.raw_confidence < 0 || x.raw_confidence > 1 || x.sample_limit !== 1000) throw new Error('Invalid classification');
  return { label: x.label, score: x.raw_confidence, reason: x.reason, evaluatedAt: time(x.evaluated_at), sampleSize: integer(x.sample_size, 1000) };
}
export function parseAnomalies(value: unknown, source: SourceId): { windows: AnomalyWindow[]; threshold: number; baselineMin: number; baselineLimit: number } {
  const x = obj(value);
  if (x.source !== source || x.method !== 'rolling_mad_observed_windows' || x.calibration !== 'uncalibrated heuristic, not a probability' || !Array.isArray(x.windows) || x.windows.length > 1440 || typeof x.threshold !== 'number' || !Number.isFinite(x.threshold) || x.threshold <= 0) throw new Error('Invalid anomalies');
  const baselineMin = integer(x.baseline_min, 1440);
  const baselineLimit = integer(x.baseline_limit, 1440);
  if (baselineMin < 1 || baselineLimit < baselineMin) throw new Error('Invalid baseline');
  const windows = x.windows.map((value: unknown) => {
    const row = obj(value);
    if (typeof row.status !== 'string' || !['scored', 'zero_mad', 'insufficient_baseline'].includes(row.status)) throw new Error('Invalid score status');
    if (row.status === 'scored' ? (typeof row.score !== 'number' || !Number.isFinite(row.score) || typeof row.is_anomaly !== 'boolean') : (row.score !== null || row.is_anomaly !== null)) throw new Error('Invalid anomaly score');
    return { minute: time(row.minute), count: integer(row.count), status: row.status, score: row.score as number | null, isAnomaly: row.is_anomaly as boolean | null };
  });
  return { windows, threshold: x.threshold, baselineMin, baselineLimit };
}
export function parseUsgs(value: unknown): Usgs {
  const x = obj(value);
  const checkedAt = time(x.checked_at);
  if (x.status === 'unknown') return { status: 'unknown', checkedAt };
  if (x.status !== 'observed' || x.historical_loss !== 'unknown' || typeof x.inflight_unresolved !== 'boolean') throw new Error('Invalid USGS poll status');
  return { status: 'observed', checkedAt, attempts: integer(x.attempts), completed: integer(x.completed), uncertain: integer(x.unknown_loss_batches), potential: integer(x.potential_unacknowledged_observations), inFlight: x.inflight_unresolved, countersSince: x.counters_since === null ? null : time(x.counters_since) };
}
export async function loadClassification(source: SourceId, signal: AbortSignal) {
  return parseClassification(await readBounded(`/api/classification?source=${encodeURIComponent(source)}`, signal), source);
}
export async function loadAnomalies(source: SourceId, signal: AbortSignal) {
  return parseAnomalies(await readBounded(`/api/metrics/anomalies?source=${encodeURIComponent(source)}`, signal), source);
}
export async function loadUsgs(signal: AbortSignal) {
  return parseUsgs(await readBounded('/api/sources/usgs', signal));
}
