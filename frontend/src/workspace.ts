/**
 * Workspace home and the read-only evidence screens: the home variant is chosen from real
 * control-plane state, and each screen parses one endpoint that already exists.
 *
 * Sources of truth:
 *   GET /sources + GET /ingest/state      — configured sources, lifecycle, projection lag
 *   GET /v3/dead-letters                  — rejected records and reason codes
 *   GET /v3/data-quality                  — event/quarantine counts and consumer retry counters
 *   GET /v3/consumer-lag                  — consumer-group lag evidence (or "not configured")
 *   GET /v3/recovery                      — recorded recovery events (or "not configured")
 *
 * Anything an endpoint does not expose is `null` and renders as "not measured", never as zero.
 */

import { readBounded } from './projection.ts';
import { parseSources, parseIngestState } from './sources.ts';
import type { Source, SourcesData, IngestStateView } from './sources.ts';

export type HomeVariant = 'idle' | 'active' | 'failure';

export type WorkspaceState = { sourceList: SourcesData; ingest: IngestStateView };

/** The home variant is a function of real state only; there is no "no data" disguise. */
export function selectHomeVariant(input: {
  sources: Source[];
  dataMode?: 'live' | 'idle' | 'replay' | null;
  processed?: boolean;
}): HomeVariant {
  if (input.sources.some(source => source.state === 'failed')) return 'failure';
  const active = input.sources.some(source =>
    source.state === 'running' || source.state === 'connecting' || source.state === 'paused'
    || (source.recordsIngested ?? 0) > 0);
  if (active || input.processed || input.dataMode === 'live') return 'active';
  return 'idle';
}

/** Failed sources first (the affected one), then sources that still report a last error. */
export function sourcesByTrouble(sources: Source[]): Source[] {
  const rank = (source: Source) => (source.state === 'failed' ? 0 : source.lastError ? 1 : 2);
  return [...sources].sort((a, b) => rank(a) - rank(b));
}

/** Steps a first-time or configured-but-stopped workspace should take next. */
export function idleSteps(sources: Source[]): { key: string; label: string; detail: string }[] {
  if (sources.length === 0) {
    return [
      { key: 'add', label: 'Add a source', detail: 'Pick Wikimedia SSE, USGS polling, or upload a CSV.' },
      { key: 'validate', label: 'Validate it', detail: 'Check the upstream answers before ingesting.' },
      { key: 'start', label: 'Start ingestion', detail: 'Records begin only after you start the source.' },
    ];
  }
  return [
    { key: 'validate', label: 'Validate the source', detail: 'Confirm the upstream still answers.' },
    { key: 'start', label: 'Start ingestion', detail: 'Configured sources are not collecting until started.' },
  ];
}

export async function loadWorkspaceState(signal: AbortSignal): Promise<WorkspaceState> {
  const [list, ingest] = await Promise.all([
    readBounded('/api/sources', signal),
    readBounded('/api/ingest/state', signal),
  ]);
  return { sourceList: parseSources(list), ingest: parseIngestState(ingest) };
}

/* ---- shared scalar parsing ---- */

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response object');
  return value as Record<string, unknown>;
}

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function scalar(value: unknown): string | number | null {
  if (typeof value === 'string') return value.slice(0, 300);
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return null;
}

function records(value: unknown): Record<string, string | number | null>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(row => row && typeof row === 'object' && !Array.isArray(row)).slice(0, 200)
    .map(row => Object.fromEntries(Object.entries(row as Record<string, unknown>).slice(0, 12).map(([k, v]) => [k.slice(0, 60), scalar(v)])));
}

function limitations(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').slice(0, 6) : [];
}

/* ---- quarantine / dead letters ---- */

export type DeadLetter = { topic: string; partition: number | null; offset: number | null; source: string; reason: string; digest: string | null };
export type DeadLetters = { entries: DeadLetter[]; total: number | null; returned: number; limitations: string[] };

export function parseDeadLetters(value: unknown): DeadLetters {
  const root = obj(value);
  const entries = (Array.isArray(root.entries) ? root.entries : []).slice(0, 200).map(raw => {
    const row = obj(raw);
    return {
      topic: typeof row.topic === 'string' ? row.topic.slice(0, 120) : 'unknown',
      partition: count(row.partition),
      offset: count(row.offset),
      source: typeof row.source === 'string' ? row.source.slice(0, 120) : 'unknown',
      reason: typeof row.reason === 'string' ? row.reason.slice(0, 120) : 'unknown',
      digest: typeof row.digest === 'string' ? row.digest.slice(0, 128) : null,
    };
  });
  return { entries, total: count(root.total), returned: count(root.returned) ?? entries.length, limitations: limitations(root.limitations) };
}

export function reasonCounts(entries: DeadLetter[]): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1);
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/* ---- data quality ---- */

export type DataQuality = {
  source: string;
  totalEvents: number | null;
  quarantinedTotal: number | null;
  reasons: { reason: string; count: number }[];
  consecutiveRetriable: number | null;
  totalRetriable: number | null;
  limitations: string[];
};

export function parseDataQuality(value: unknown): DataQuality {
  const root = obj(value);
  const rawReasons = root.quarantine_reasons && typeof root.quarantine_reasons === 'object' && !Array.isArray(root.quarantine_reasons)
    ? Object.entries(root.quarantine_reasons as Record<string, unknown>) : [];
  return {
    source: typeof root.source === 'string' ? root.source.slice(0, 120) : 'unknown',
    totalEvents: count(root.total_events),
    quarantinedTotal: count(root.quarantined_total),
    reasons: rawReasons.map(([reason, n]) => ({ reason: reason.slice(0, 120), count: count(n) ?? 0 })).slice(0, 50),
    consecutiveRetriable: count(root.consumer_consecutive_retriable),
    totalRetriable: count(root.consumer_total_retriable),
    limitations: limitations(root.limitations),
  };
}

export type Expectation = { name: string; detail: string; pass: boolean | null; count: number | null };

/** Named expectations, each decided only by a count this endpoint actually returns. */
export function qualityExpectations(q: DataQuality): Expectation[] {
  return [
    { name: 'No records quarantined', detail: 'Every accepted record reaches Silver.', pass: q.quarantinedTotal === null ? null : q.quarantinedTotal === 0, count: q.quarantinedTotal },
    { name: 'Consumer retry streak is zero', detail: 'No consecutive retriable consumer errors.', pass: q.consecutiveRetriable === null ? null : q.consecutiveRetriable === 0, count: q.consecutiveRetriable },
  ];
}

/* ---- consumer lag and recovery ---- */

export type ConsumerLag =
  | { available: false; reason: string; limitations: string[] }
  | { available: true; basis: string | null; group: string | null; observedAt: string | null; partitions: Record<string, string | number | null>[]; limitations: string[] };

export function parseConsumerLag(value: unknown): ConsumerLag {
  const root = obj(value);
  if (root.available !== true) {
    return { available: false, reason: typeof root.reason === 'string' ? root.reason.slice(0, 200) : 'lag evidence is not available', limitations: limitations(root.limitations) };
  }
  return {
    available: true,
    basis: typeof root.basis === 'string' ? root.basis.slice(0, 120) : null,
    group: typeof root.group === 'string' ? root.group.slice(0, 120) : null,
    observedAt: typeof root.observed_at === 'string' ? root.observed_at.slice(0, 40) : null,
    partitions: records(root.partitions),
    limitations: limitations(root.limitations),
  };
}

export type Recovery =
  | { available: false; reason: string; limitations: string[] }
  | { available: true; recoveries: Record<string, string | number | null>[]; limitations: string[] };

export function parseRecovery(value: unknown): Recovery {
  const root = obj(value);
  if (root.available !== true) {
    return { available: false, reason: typeof root.reason === 'string' ? root.reason.slice(0, 200) : 'recovery evidence is not available', limitations: limitations(root.limitations) };
  }
  return { available: true, recoveries: records(root.recoveries), limitations: limitations(root.limitations) };
}

async function loadJson(path: string, signal: AbortSignal): Promise<unknown> {
  return readBounded(path, signal);
}

export const loadDeadLetters = (signal: AbortSignal) => loadJson('/api/v3/dead-letters', signal).then(parseDeadLetters);
export const loadDataQuality = (signal: AbortSignal) => loadJson('/api/v3/data-quality', signal).then(parseDataQuality);
export const loadConsumerLag = (signal: AbortSignal) => loadJson('/api/v3/consumer-lag', signal).then(parseConsumerLag);
export const loadRecovery = (signal: AbortSignal) => loadJson('/api/v3/recovery', signal).then(parseRecovery);

/* ---- per-source recent windows ---- */

export type SourceWindow = { minute: string; count: number };

export function parseSourceWindows(value: unknown): SourceWindow[] {
  const root = obj(value);
  if (!Array.isArray(root.windows)) throw new Error('Invalid window response');
  return root.windows.slice(0, 1440).map(raw => {
    const row = obj(raw);
    if (typeof row.minute !== 'string' || typeof row.count !== 'number' || !Number.isSafeInteger(row.count) || row.count < 0) throw new Error('Invalid window row');
    return { minute: row.minute.slice(0, 40), count: row.count };
  });
}

export async function loadSourceWindows(source: string, signal: AbortSignal): Promise<SourceWindow[]> {
  return parseSourceWindows(await readBounded(`/api/metrics/windows?source=${encodeURIComponent(source)}`, signal));
}
