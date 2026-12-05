export type WindowCount = { minute: string; count: number };
export type Projection = { windows: WindowCount[] };

export function parseProjection(health: unknown, payload: unknown): Projection {
  if (!health || typeof health !== 'object' || !('status' in health) || health.status !== 'ok' || !('scope' in health) || health.scope !== 'projection only') throw new Error('Invalid projection health response');
  if (!payload || typeof payload !== 'object' || !('windows' in payload) || !Array.isArray(payload.windows) || payload.windows.length > 1440) throw new Error('Invalid window response');
  const windows = payload.windows.map((entry: unknown) => {
    if (!entry || typeof entry !== 'object' || !('minute' in entry) || typeof entry.minute !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/.test(entry.minute) || !Number.isFinite(Date.parse(entry.minute)) || !('count' in entry) || !Number.isSafeInteger(entry.count) || (entry.count as number) < 0) throw new Error('Invalid window entry');
    return { minute: entry.minute, count: entry.count as number };
  });
  return { windows };
}

export async function loadProjection(signal: AbortSignal): Promise<Projection> {
  const read = async (path: string) => {
    const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Projection request failed (${response.status})`);
    const body = await response.text();
    if (body.length > 200_000) throw new Error('Projection response too large');
    return JSON.parse(body) as unknown;
  };
  const [health, windows] = await Promise.all([read('/api/health'), read('/api/metrics/windows')]);
  return parseProjection(health, windows);
}
