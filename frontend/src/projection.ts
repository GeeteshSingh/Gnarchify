export type WindowCount = { minute: string; count: number };
type Probe = { status: string; checkedAt: string | null };
export type Projection = {
  windows: WindowCount[];
  overall: 'ok' | 'degraded';
  projection: Probe;
  broker: Probe;
  source: Probe;
  mode: 'live' | 'synthetic' | 'unspecified';
  attribution: string;
};
const MAX_RESPONSE_BYTES = 200_000;

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid API object');
  return value as Record<string, unknown>;
}
function probe(value: unknown, allowed: string[]): Probe {
  const item = object(value);
  if (typeof item.status !== 'string' || !allowed.includes(item.status) || !(item.checked_at === null || (typeof item.checked_at === 'string' && item.checked_at.length <= 40 && Number.isFinite(Date.parse(item.checked_at))))) throw new Error('Invalid component probe');
  return { status: item.status, checkedAt: item.checked_at };
}
export function parseProjection(health: unknown, payload: unknown, provenance: unknown): Projection {
  if (!health || typeof health !== 'object' || !('status' in health) || health.status !== 'ok' || !('scope' in health) || health.scope !== 'projection only') throw new Error('Invalid projection health response');
  const h = object(health);
  if (h.overall_status !== 'ok' && h.overall_status !== 'degraded') throw new Error('Invalid overall status');
  const components = object(h.components);
  const p = object(provenance);
  if (p.mode !== 'live' && p.mode !== 'synthetic' && p.mode !== 'unspecified') throw new Error('Invalid provenance mode');
  if (p.mode_basis !== 'operator configured; not verified from records' || object(p.replay).status !== 'unknown') throw new Error('Invalid provenance semantics');
  if (typeof p.attribution !== 'string' || p.attribution.length > 200) throw new Error('Invalid attribution');
  if (!payload || typeof payload !== 'object' || !('windows' in payload) || !Array.isArray(payload.windows) || payload.windows.length > 1440) throw new Error('Invalid window response');
  const windows = payload.windows.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || !('minute' in entry) || typeof entry.minute !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/.test(entry.minute) || !Number.isFinite(Date.parse(entry.minute)) || !('count' in entry) || !Number.isSafeInteger(entry.count) || (entry.count as number) < 0) throw new Error('Invalid window entry');
    return { minute: entry.minute, count: entry.count as number };
  });
  return { windows, overall: h.overall_status, projection: probe(components.projection, ['readable']), broker: probe(components.broker, ['reachable', 'unavailable', 'unknown']), source: probe(components.source, ['recent_ack', 'rejected', 'unknown']), mode: p.mode, attribution: p.attribution };
}

export async function readBoundedBytes(path: string, signal: AbortSignal, maxBytes = MAX_RESPONSE_BYTES): Promise<Uint8Array> {
    const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Projection request failed (${response.status})`);
    if (!response.body) throw new Error('Projection response has no body');
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('Projection response too large');
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return bytes;
    } finally {
      reader.releaseLock();
    }
}
export async function readBounded(path: string, signal: AbortSignal): Promise<unknown> {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBoundedBytes(path, signal))) as unknown;
}
export async function loadProjection(signal: AbortSignal): Promise<Projection> {
  const [health, windows, provenance] = await Promise.all([readBounded('/api/health', signal), readBounded('/api/metrics/windows', signal), readBounded('/api/provenance', signal)]);
  return parseProjection(health, windows, provenance);
}
