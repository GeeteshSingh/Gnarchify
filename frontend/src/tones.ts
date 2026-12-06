export type Tone = 'healthy' | 'degraded' | 'unknown';

const healthy = new Set(['ok', 'healthy', 'readable', 'reachable', 'recent_ack', 'progressing', 'quiet']);
const degraded = new Set(['degraded', 'retrying', 'rejected', 'unavailable', 'stale', 'failed', 'warning']);

// Anything unrecognised stays unknown: absence or staleness must never read as healthy.
export function probeTone(status: string): Tone {
  const key = status.trim().toLowerCase();
  if (healthy.has(key)) return 'healthy';
  if (degraded.has(key)) return 'degraded';
  return 'unknown';
}
