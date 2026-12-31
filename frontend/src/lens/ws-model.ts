/** Engineering workspace model — pure and deterministic over the real API payloads.
 *
 * Every reading on the workspace carries its own unit, window, source and scope. Nothing here
 * invents a measurement: when the runtime does not expose a series the reading is marked
 * `measured: false` with the reason, and the UI renders "not measured" rather than a zero.
 */

import type { Projection, WindowCount } from '../projection.ts';
import type { IngestState } from '../ingestState.ts';
import type { Snapshot, Component } from '../health.ts';
import type { DeadLetters } from '../workspace.ts';
import type { ConsumerLag } from '../workspace.ts';
import type { Snapshot as HealthSnapshot } from '../health.ts';

export type WsView = 'overview' | 'sources' | 'explore' | 'quarantine' | 'alerts' | 'runs';
export const WS_VIEWS: WsView[] = ['overview', 'sources', 'explore', 'quarantine', 'alerts', 'runs'];

export const WS_VIEW_TITLE: Record<WsView, { label: string; lead: string }> = {
  overview: { label: 'Overview', lead: 'What is happening now, what needs attention, and the next useful action.' },
  sources: { label: 'Sources', lead: 'Every configured source, its lifecycle state and the controls the runtime allows.' },
  explore: { label: 'Records & fields', lead: 'Bronze, Silver and Gold rows the runtime holds, read through the bounded explore API.' },
  quarantine: { label: 'Quarantine', lead: 'Rows the pipeline rejected, with their reason codes and digests.' },
  alerts: { label: 'Alerts', lead: 'Anomaly scores over recorded windows. Scores are uncalibrated heuristics.' },
  runs: { label: 'Recorded runs', lead: 'One verified recorded run that needs no runtime and calls no API.' },
};

export function wsViewFromHash(hash: string): WsView {
  const query = hash.replace(/^#/, '').split('?')[1] ?? '';
  const view = new URLSearchParams(query).get('view');
  return (WS_VIEWS as string[]).includes(view ?? '') ? (view as WsView) : 'overview';
}

export const WS_WINDOWS = [15, 60, 240] as const;
export type WsWindow = typeof WS_WINDOWS[number];
export function wsWindowFromHash(hash: string): WsWindow {
  const query = hash.replace(/^#/, '').split('?')[1] ?? '';
  const raw = Number(new URLSearchParams(query).get('window'));
  return (WS_WINDOWS as readonly number[]).includes(raw) ? (raw as WsWindow) : 15;
}

export type Reading = {
  id: string;
  label: string;
  value: string;
  unit: string;
  window: string;
  source: string;
  scope: string;
  measured: boolean;
  note: string | null;
};

export const NOT_MEASURED = 'not measured';

/** Which condition the screen is in, kept separate from the readings it shows. A recorded
 * artifact is never a runtime failure, and a runtime that was never configured is not the
 * same state as one that was reachable a minute ago. */
export type RuntimeState = 'not-configured' | 'unreachable-no-reading' | 'unreachable-stale-reading' | 'connected' | 'simulated' | 'recorded';

export const RUNTIME_STATE: Record<RuntimeState, { word: string; tone: 'live' | 'simulated' | 'unknown' | 'warn' | 'recorded'; banner: string }> = {
  'connected': {
    word: 'Runtime connected',
    tone: 'live',
    banner: 'Readings below come from the local runtime that answered this page.',
  },
  'not-configured': {
    word: 'Runtime not configured',
    tone: 'unknown',
    banner: 'No LiveLens runtime answered at /api on this host. This page is static, so nothing here is measured — these are not zero readings.',
  },
  'unreachable-no-reading': {
    word: 'Runtime unreachable · no reading',
    tone: 'warn',
    banner: 'The runtime did not answer and no earlier read succeeded, so there is nothing to show. These are not zero readings.',
  },
  'unreachable-stale-reading': {
    word: 'Runtime unreachable · stale reading',
    tone: 'warn',
    banner: 'The runtime answered earlier but did not answer the last probe. Readings below are the last successful read, not current values.',
  },
  'simulated': {
    word: 'Simulated scenario',
    tone: 'simulated',
    banner: 'Values come from the deterministic playground engine and are illustrative, not live runtime data.',
  },
  'recorded': {
    word: 'Recorded artifact · not live',
    tone: 'recorded',
    banner: 'This run was recorded and is replayed from static artifacts; it calls no runtime and inherits no runtime error.',
  },
};

/** The state for a screen. A recorded view is always `recorded`, whatever the runtime did. */
export function runtimeStateFor(input: { view: WsView; probeAnswered: boolean; probeRefused: boolean; hasReading: boolean }): RuntimeState {
  if (input.view === 'runs') return 'recorded';
  if (input.probeRefused) return 'not-configured';
  if (input.probeAnswered) return 'connected';
  return input.hasReading ? 'unreachable-stale-reading' : 'unreachable-no-reading';
}

/** The last `minutes` of the window series, oldest first, whatever order the API sent them in.
 * `GET /api/metrics/windows` answers newest-first, so the slice is taken after ordering. */
export function windowSlice(windows: WindowCount[], minutes: number): WindowCount[] {
  const ordered = [...windows].sort((a, b) => Date.parse(a.minute) - Date.parse(b.minute));
  return ordered.slice(Math.max(0, ordered.length - minutes));
}

export function seriesWindowLabel(points: WindowCount[], minutes: number): string {
  if (points.length === 0) return `last ${minutes} min · no recorded window`;
  const first = points[0].minute;
  const last = points[points.length - 1].minute;
  return `last ${minutes} min · ${first.slice(11, 16)}–${last.slice(11, 16)} UTC`;
}

const fmt = (n: number) => n.toLocaleString('en-US');

export function modeLabel(projection: Projection | null): { word: string; tone: 'live' | 'simulated' | 'unknown' } {
  if (!projection) return { word: 'No reading', tone: 'unknown' };
  if (projection.mode === 'live') return { word: 'Runtime data', tone: 'live' };
  if (projection.mode === 'synthetic') return { word: 'Simulated data', tone: 'simulated' };
  return { word: 'Mode unspecified', tone: 'unknown' };
}

/** Provenance wording: the mode is what the operator configured, not something verified from
 * the records, so the tag says so wherever it is shown. */
export const MODE_BASIS = 'operator configured; not verified from records';

/** A duration in seconds written the way a person reads it, with its unit. */
export function ageWords(seconds: number): { value: string; unit: string } {
  if (seconds < 90) return { value: fmt(seconds), unit: 'seconds since the last ingest' };
  if (seconds < 5400) return { value: (seconds / 60).toFixed(1), unit: 'minutes since the last ingest' };
  if (seconds < 172800) return { value: (seconds / 3600).toFixed(1), unit: 'hours since the last ingest' };
  return { value: (seconds / 86400).toFixed(1), unit: 'days since the last ingest' };
}

/** Records seen in the selected window, summed from the projection's minute windows. */
export function recordsReading(projection: Projection | null, minutes: number): Reading {
  const scope = modeLabel(projection).word;
  if (!projection) return { id: 'records', label: 'Records in window', value: NOT_MEASURED, unit: 'events', window: `last ${minutes} min`, source: 'GET /api/metrics/windows', scope, measured: false, note: 'The projection has not answered yet.' };
  const points = windowSlice(projection.windows, minutes);
  const total = points.reduce((sum, point) => sum + point.count, 0);
  return {
    id: 'records',
    label: 'Records in window',
    value: fmt(total),
    unit: 'events',
    window: seriesWindowLabel(points, minutes),
    source: `GET /api/metrics/windows · ${projection.sourceLabel}`,
    scope: `${scope} · ${MODE_BASIS}`, 
    measured: points.length > 0,
    note: points.length === 0 ? 'No window has been recorded yet.' : null,
  };
}

export function storedReading(projection: Projection | null): Reading {
  const scope = modeLabel(projection).word;
  if (!projection) return { id: 'stored', label: 'Stored records', value: NOT_MEASURED, unit: 'events', window: 'as of the last projection read', source: 'GET /api/health · components.projection', scope, measured: false, note: null };
  const value = projection.eventCount;
  return {
    id: 'stored',
    label: 'Stored records',
    value: value === null ? NOT_MEASURED : fmt(value),
    unit: 'events',
    window: 'as of the last projection read',
    source: 'GET /api/health · components.projection.event_count',
    scope: `${scope} · Silver projection · ${MODE_BASIS}`,
    measured: value !== null,
    note: value === null ? 'The projection did not report an event count.' : projection.latestIngest ? `Latest ingest ${projection.latestIngest}` : 'No ingest time recorded',
  };
}

export function quarantinedReading(projection: Projection | null): Reading {
  const scope = modeLabel(projection).word;
  if (!projection) return { id: 'quarantined', label: 'Quarantined records', value: NOT_MEASURED, unit: 'events', window: 'as of the last projection read', source: 'GET /api/health · components.projection', scope, measured: false, note: null };
  const value = projection.quarantineCount;
  return {
    id: 'quarantined',
    label: 'Quarantined records',
    value: value === null ? NOT_MEASURED : fmt(value),
    unit: 'events',
    window: 'as of the last projection read',
    source: 'GET /api/health · components.projection.quarantine_count',
    scope: `${scope} · quarantine store · ${MODE_BASIS}`,
    measured: value !== null,
    note: value === null ? 'The projection did not report a quarantine count.' : 'Rejected rows are kept with their reason code; they are not dropped.',
  };
}

/** Age of the newest recorded ingest, in seconds, with the instant it came from. */
export function freshnessReading(projection: Projection | null, now: number): Reading {
  const scope = modeLabel(projection).word;
  if (!projection) return { id: 'freshness', label: 'Freshness', value: NOT_MEASURED, unit: 'seconds since the last ingest', window: `at ${new Date(now).toISOString().slice(11, 19)} UTC`, source: 'GET /api/health · components.projection.latest_ingest_time', scope, measured: false, note: null };
  if (!projection.latestIngest) {
    return { id: 'freshness', label: 'Freshness', value: NOT_MEASURED, unit: 'seconds since the last ingest', window: `at ${new Date(now).toISOString().slice(11, 19)} UTC`, source: 'GET /api/health · components.projection.latest_ingest_time', scope: `${scope} · Silver projection`, measured: false, note: 'No ingest has been recorded yet.' };
  }
  const ageSeconds = Math.max(0, Math.round((now - Date.parse(projection.latestIngest)) / 1000));
  const age = ageWords(ageSeconds);
  return {
    id: 'freshness',
    label: 'Freshness',
    value: age.value,
    unit: age.unit,
    window: `at ${new Date(now).toISOString().slice(11, 19)} UTC · latest ingest ${projection.latestIngest}`,
    source: 'GET /api/health · components.projection.latest_ingest_time',
    scope: `${scope} · Silver projection · ${MODE_BASIS}`,
    measured: true,
    note: ageSeconds > 300
      ? 'No ingest for more than five minutes. This is the runtime\'s consumed position (the newest stored record), not the producer\'s clock: the workspace cannot see how far the feed is ahead of the consumer.'
      : null,
  };
}

/** Minutes since the previous non-empty window, per recorded minute — derived from the same
 * series, so a reader can see silence without a second endpoint. */
export function freshnessSeries(windows: WindowCount[], minutes: number): { minute: string; gap: number | null }[] {
  const slice = windowSlice(windows, minutes);
  let lastSeen: number | null = null;
  let index = 0;
  return slice.map(point => {
    const t = Date.parse(point.minute);
    if (point.count > 0) lastSeen = t;
    index += 1;
    if (lastSeen === null) return { minute: point.minute, gap: null };
    return { minute: point.minute, gap: Math.max(0, Math.round((t - lastSeen) / 60000)) };
  });
}

export function throughputSeries(windows: WindowCount[], minutes: number): { minute: string; count: number }[] {
  return windowSlice(windows, minutes).map(point => ({ minute: point.minute, count: point.count }));
}

/** Mean events per minute over the slice, or null when no minute has been recorded. */
export function throughputRate(windows: WindowCount[], minutes: number): number | null {
  const slice = windowSlice(windows, minutes);
  if (slice.length === 0) return null;
  return slice.reduce((sum, point) => sum + point.count, 0) / slice.length;
}

export function throughputReading(windows: WindowCount[], minutes: number, sourceLabel: string, scopeWord: string): Reading {
  const slice = windowSlice(windows, minutes);
  const rate = throughputRate(windows, minutes);
  return {
    id: 'throughput',
    label: 'Throughput',
    value: rate === null ? NOT_MEASURED : rate.toFixed(1),
    unit: 'events per minute',
    window: seriesWindowLabel(slice, minutes),
    source: `GET /api/metrics/windows · ${sourceLabel}`,
    scope: `${scopeWord} · mean over recorded minutes`,
    measured: rate !== null,
    note: slice.length === 0 ? 'No recorded minute in this window.' : null,
  };
}

/** Buffer occupancy is only known when the runtime exposes consumer lag evidence. */
export function bufferReading(lag: ConsumerLag | null): Reading {
  const base = { id: 'buffer', label: 'Buffer occupancy', unit: 'messages behind the consumer', window: 'as of the last evidence read', source: 'GET /api/v3/consumer-lag' };
  if (!lag) return { ...base, value: NOT_MEASURED, scope: 'evidence endpoint not read', measured: false, note: null };
  if (!lag.available) return { ...base, value: NOT_MEASURED, scope: 'evidence file not configured', measured: false, note: 'The runtime answered but holds no consumer-lag evidence; this is not zero.' };
  const numeric = lag.partitions.map(partition => partition.lag ?? partition.messages ?? partition.offset_lag).filter((value): value is number => typeof value === 'number');
  if (numeric.length === 0) return { ...base, value: NOT_MEASURED, scope: 'evidence file reported by the runtime', measured: false, note: 'The evidence file carried no numeric lag reading.' };
  const total = numeric.reduce((sum, value) => sum + value, 0);
  return { ...base, value: fmt(total), scope: `evidence file reported by the runtime · group ${lag.group ?? 'not reported'}`, measured: true, note: lag.observedAt ? `Observed ${lag.observedAt}` : null };
}

/** Processing time is not exposed by the read-only API; say so rather than invent a number. */
export function latencyReading(): Reading {
  return { id: 'latency', label: 'Processing time', value: NOT_MEASURED, unit: 'milliseconds', window: 'no window recorded', source: 'no endpoint exposes a per-event processing time', scope: 'not exposed by this runtime', measured: false, note: 'The read-only API reports counts and probe states, not stage timings.' };
}

/* ---- pipeline health by stage ---- */

export type StageRow = { stage: string; label: string; state: 'green' | 'amber' | 'red' | 'grey'; detail: string; componentId: string | null };

const STAGE_MATCHERS: { stage: string; label: string; match: RegExp }[] = [
  { stage: 'collect', label: 'Collect', match: /source|collect|feed|ingest/i },
  { stage: 'store', label: 'Store', match: /broker|topic|kafka|bronze/i },
  { stage: 'clean', label: 'Clean', match: /silver|clean|valid|projection/i },
  { stage: 'analyse', label: 'Analyse', match: /analyse|analyz|window|scorer/i },
  { stage: 'deliver', label: 'Deliver', match: /api|consumer|deliver|serve/i },
];

/** Map the health snapshot's components onto the five stages. A stage with no component is
 * grey and says "not measured" — never green by default. */
export function stageRows(snapshot: Snapshot | HealthSnapshot | null): StageRow[] {
  return STAGE_MATCHERS.map(matcher => {
    const component: Component | undefined = snapshot?.components.find(item => matcher.match.test(item.id) || matcher.match.test(item.kind));
    if (!component) return { stage: matcher.stage, label: matcher.label, state: 'grey', detail: 'Not measured — no component in the snapshot matches this stage.', componentId: null };
    const metricText = component.metrics.slice(0, 2).map(([k, v]) => `${k}: ${v}`).join(' · ');
    return {
      stage: matcher.stage,
      label: matcher.label,
      state: component.status,
      detail: `${component.check.result}${component.check.reason ? ` — ${component.check.reason}` : ''}${metricText ? ` · ${metricText}` : ''}`,
      componentId: component.id,
    };
  });
}

/** Shader uniform per stage from the mapped health states. */
export function stageUniforms(rows: StageRow[]): number[] {
  return rows.map(row => (row.state === 'green' ? 0 : row.state === 'amber' ? 1 : row.state === 'red' ? 2 : 3));
}

/** Lumen's reading for the workspace overview: cause, impact, evidence and next action, built
 * only from measured fields. */
export type WsLumen = { title: string; cause: string; impact: string; evidence: string; next: string; nav: { id: WsView | 'ingest-state'; label: string }[] };

export function overviewLumen(projection: Projection | null, stage: StageRow[], ingest: IngestState | null): WsLumen {
  if (!projection) {
    return {
      title: 'Waiting for the runtime.',
      cause: 'The local API has not answered, so there is nothing measured to explain.',
      impact: 'Every panel on this view stays empty until a reading arrives.',
      evidence: 'No projection read has succeeded yet; no value is shown in its place.',
      next: 'Check that the local runtime is running, then recheck.',
      nav: [{ id: 'sources', label: 'Open Sources' }],
    };
  }
  const red = stage.filter(row => row.state === 'red');
  const amber = stage.filter(row => row.state === 'amber');
  const unknown = stage.filter(row => row.state !== 'green' && row.state !== 'amber' && row.state !== 'red');
  const named = (rows: StageRow[]) => rows.map(row => row.label).join(', ');
  const stored = `${projection.eventCount === null ? 'no stored count was reported' : `${fmt(projection.eventCount)} events stored`}${projection.quarantineCount === null ? '' : ` · ${fmt(projection.quarantineCount)} quarantined`}`;
  const windowText = projection.windows.length === 0
    ? 'no minute window recorded'
    : `${projection.windows.length} minute windows recorded, ${projection.windows[projection.windows.length - 1].minute.slice(11, 16)}–${projection.windows[0].minute.slice(11, 16)} UTC`;
  const title = red.length
    ? 'A stage component is failing.'
    : amber.length
      ? 'A stage component is degraded.'
      : unknown.length
        ? 'Some stages are not measured.'
        : 'Every measured stage is green.';
  const why = red.length
    ? `${named(red)} reported a failure in the health snapshot.`
    : amber.length
      ? `${named(amber)} reported a degraded state in the health snapshot.`
      : unknown.length
        ? `${named(unknown)} ${unknown.length === 1 ? 'is' : 'are'} not measured — the health snapshot has no reading for ${unknown.length === 1 ? 'it' : 'them'}.`
        : 'All five stage components reported green in the health snapshot.';
  const affected = red.length || amber.length
    ? `${named([...red, ...amber])} — see the stage rows for each component's own reason.`
    : unknown.length
      ? `${named(unknown)} — nothing is inferred for a stage the snapshot does not measure.`
      : 'No stage is flagged in the snapshot.';
  const next = red.length
    ? 'Open the failing component in Pipeline health or check the source in Sources.'
    : amber.length
      ? 'Open the degraded component in Pipeline health or check the source in Sources.'
      : unknown.length
        ? 'Open Pipeline health to see which component has no reading; this summary does not claim it is healthy.'
        : 'Keep watching; nothing in the snapshot needs an action right now.';
  return {
    title,
    cause: why,
    impact: affected,
    evidence: `Silver projection read: ${stored}; ${windowText}; source ${projection.sourceLabel}; ${MODE_BASIS}.`,
    next,
    nav: [{ id: 'sources', label: 'Open Sources' }, { id: 'explore', label: 'Read the records' }],
  };
}

export function deadLetterSummary(dead: DeadLetters | null): { held: string; reasons: { reason: string; count: number }[] | null } {
  if (!dead) return { held: NOT_MEASURED, reasons: null };
  const reasons = new Map<string, number>();
  for (const entry of dead.entries) reasons.set(entry.reason, (reasons.get(entry.reason) ?? 0) + 1);
  return {
    held: dead.total === null ? NOT_MEASURED : fmt(dead.total),
    reasons: Array.from(reasons.entries()).map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
}

/** The source that the workspace reads first: the first configured one, else the projection's. */
export function primarySource(): string {
  return 'wikimedia.recentchange';
}

export type { ConsumerLag };
