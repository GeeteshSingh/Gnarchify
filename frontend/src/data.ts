export type Source = {
  id: string;
  state: 'UNKNOWN' | 'DEGRADED';
  transport: string;
  verdict: 'UNKNOWN' | 'MICRO_BATCH';
  score: number | null;
  freshness: string;
  rate: string;
};

export type Alert = {
  id: string;
  severity: 'WARNING';
  name: string;
  source: string;
  observed: string;
  threshold: string;
  window: string;
};

export type DashboardData = { sources: Source[]; alerts: Alert[] };
export type DataState = { status: 'ready'; data: DashboardData } | { status: 'loading' | 'empty' | 'error'; message: string };

// Provisional view model only: a backend adapter must validate and map its final contract.
export const fixture: DashboardData = {
  sources: [
    { id: 'wikimedia-recentchange', state: 'DEGRADED', transport: 'SSE', verdict: 'MICRO_BATCH', score: 0.62, freshness: '3 s', rate: '412 ev/s' },
    { id: 'usgs-earthquakes', state: 'UNKNOWN', transport: 'HTTP POLL', verdict: 'UNKNOWN', score: null, freshness: '—', rate: '—' },
    { id: 'csv-import', state: 'UNKNOWN', transport: 'FILE', verdict: 'UNKNOWN', score: null, freshness: '—', rate: '—' }
  ],
  alerts: [{ id: 'lag', severity: 'WARNING', name: 'End-to-end lag above threshold', source: 'wikimedia-recentchange', observed: '2.4 s', threshold: '2.0 s', window: '5 min' }]
};

export function fixtureData(): DataState {
  return { status: 'ready', data: fixture };
}
