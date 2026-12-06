import { readBounded } from './projection.ts';
import { sources as knownSources } from './observations.ts';
import type { SourceId } from './observations.ts';

export const WINDOW_MINUTES = [1, 5, 15, 60] as const;
export type WindowMinutes = typeof WINDOW_MINUTES[number];

export type AnalyticsWindow = { start: string; end: string; count: number; observedMinutes: number };
export type Analytics = {
  source: SourceId;
  windowMinutes: number;
  observedMinutes: number;
  observedWindows: number;
  totalEvents: number;
  ratePerMinute: number | null;
  windows: AnalyticsWindow[];
};

function obj(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid response');
  return value as Record<string, unknown>;
}
function integer(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) throw new Error('Invalid count');
  return value;
}
function minute(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error('Invalid window time');
  return value;
}

/** Configured source kinds from GET /sources, deduplicated and restricted to sources the projection records. */
export function parseSourceKinds(value: unknown): SourceId[] {
  const x = obj(value);
  if (!Array.isArray(x.sources) || x.sources.length > 200) throw new Error('Invalid sources');
  const seen = new Set<SourceId>();
  for (const entry of x.sources) {
    const kind = obj(entry).kind;
    if (typeof kind === 'string' && (knownSources as readonly string[]).includes(kind)) seen.add(kind as SourceId);
  }
  return Array.from(seen);
}

export function parseAnalytics(value: unknown, source: SourceId, windowMinutes: number): Analytics {
  const x = obj(value);
  if (x.schema !== 'livelens.analytics/1' || x.source !== source || x.window_minutes !== windowMinutes || !Array.isArray(x.windows) || x.windows.length > 1440) throw new Error('Invalid analytics');
  const supported = x.supported_window_minutes;
  if (!Array.isArray(supported) || !supported.includes(windowMinutes)) throw new Error('Invalid analytics window');
  const rate = x.measured_event_rate_per_minute;
  if (rate !== null && (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0)) throw new Error('Invalid event rate');
  const windows = x.windows.map((entry: unknown) => {
    const row = obj(entry);
    return { start: minute(row.start), end: minute(row.end), count: integer(row.count), observedMinutes: integer(row.observed_minutes, 1440) };
  });
  return {
    source,
    windowMinutes,
    observedMinutes: integer(x.observed_minutes, 1440),
    observedWindows: integer(x.observed_windows, 1440),
    totalEvents: integer(x.total_events),
    ratePerMinute: rate,
    windows,
  };
}

export async function loadSourceKinds(signal: AbortSignal): Promise<SourceId[]> {
  return parseSourceKinds(await readBounded('/api/sources', signal));
}

export async function loadAnalytics(source: SourceId, windowMinutes: number, signal: AbortSignal): Promise<Analytics> {
  return parseAnalytics(
    await readBounded(`/api/metrics/analytics?source=${encodeURIComponent(source)}&window_minutes=${windowMinutes}`, signal),
    source,
    windowMinutes,
  );
}
