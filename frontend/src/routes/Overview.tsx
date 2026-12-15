import { useMemo, useState } from 'react';
import type { Projection } from '../projection';
import { Bar, ChartTable, ColumnChart, Kv, Panel, State, StatusTag, statusFromProbe } from '../components';
import { sourceName, loadAnomalies } from '../observations';
import type { SourceId } from '../observations';
import { loadAnalytics, loadSourceKinds, WINDOW_MINUTES } from '../analytics';
import type { WindowMinutes } from '../analytics';
import { probeTone } from '../tones.ts';
import { loadSnapshot } from '../health';
import type { HealthStatus } from '../health';
import { useObservation } from '../useObservation';

const RANGES = [{ label: '1H', minutes: 60 }, { label: '6H', minutes: 360 }, { label: '24H', minutes: 1440 }];

const formatCount = (value: number | null) => (value === null ? '—' : value.toLocaleString());

function toBars(windows: Projection['windows'], minutes: number): Bar[] {
  const cutoff = Math.max(...windows.map(w => Date.parse(w.minute))) - minutes * 60_000;
  return windows
    .filter(w => Date.parse(w.minute) >= cutoff)
    .sort((a, b) => Date.parse(a.minute) - Date.parse(b.minute))
    .map(w => ({ label: w.minute.slice(11, 16), value: w.count }));
}

/** Ranges that are fully covered plus the smallest range that is only partially covered. */
function availableRanges(span: number): typeof RANGES {
  if (span < 0) return [];
  const full = RANGES.filter(range => range.minutes <= span + 1);
  const partial = RANGES.find(range => range.minutes > span + 1);
  return partial ? [...full, partial] : full;
}

const TONE: Record<HealthStatus, { status: 'healthy' | 'degraded' | 'failed' | 'unknown'; word: string }> = {
  green: { status: 'healthy', word: 'healthy' },
  amber: { status: 'degraded', word: 'degraded' },
  red: { status: 'failed', word: 'failed' },
  grey: { status: 'unknown', word: 'unknown' },
};

export function Overview({ data, onOpenPipeline }: { data: Projection; onOpenPipeline: () => void }) {
  const { result: health } = useObservation('snapshot', loadSnapshot);
  const snapshot = health.status === 'ready' ? health.data : null;
  const probe = useMemo(() => snapshot?.components.filter(c => c.basis === 'probe') ?? [], [snapshot]);
  const probeCounts = useMemo(() => probe.reduce((acc, component) => { acc[component.status] += 1; return acc; }, { green: 0, amber: 0, red: 0, grey: 0 } as Record<HealthStatus, number>), [probe]);
  const span = useMemo(() => {
    if (data.windows.length === 0) return 0;
    const times = data.windows.map(w => Date.parse(w.minute));
    return Math.round((Math.max(...times) - Math.min(...times)) / 60_000);
  }, [data.windows]);
  const supported = useMemo(() => availableRanges(data.windows.length === 0 ? -1 : span), [data.windows.length, span]);
  const [requested, setRequested] = useState(supported[supported.length - 1]?.label ?? '1H');
  const range = supported.some(item => item.label === requested) ? requested : supported[supported.length - 1]?.label ?? '1H';
  const bars = useMemo(() => toBars(data.windows, RANGES.find(r => r.label === range)?.minutes ?? 1440), [data.windows, range]);
  const plottedSpan = useMemo(() => {
    if (data.windows.length === 0) return 0;
    const minutes = RANGES.find(r => r.label === range)?.minutes ?? 1440;
    const cutoff = Math.max(...data.windows.map(w => Date.parse(w.minute))) - minutes * 60_000;
    const selected = data.windows.filter(w => Date.parse(w.minute) >= cutoff);
    if (selected.length === 0) return 0;
    const times = selected.map(w => Date.parse(w.minute));
    return Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 60_000) + 1);
  }, [data.windows, range]);
  const total = data.windows.reduce((sum, w) => sum + w.count, 0);
  const overall = data.overall === 'ok' ? 'healthy' : 'degraded';
  const rangeText = plottedSpan > 0 ? `last ${plottedSpan} min` : range;

  const sourceOptions = useObservation('analytics-sources', loadSourceKinds);
  const configured = sourceOptions.result.status === 'ready' ? sourceOptions.result.data : [];
  const [requestedSource, setRequestedSource] = useState<SourceId | null>(null);
  const analyticsSource = requestedSource && configured.includes(requestedSource) ? requestedSource : configured[0] ?? null;
  const [requestedWindow, setRequestedWindow] = useState<WindowMinutes>(WINDOW_MINUTES[0]);
  const analytics = useObservation(
    `analytics:${analyticsSource ?? 'none'}:${requestedWindow}`,
    signal => loadAnalytics(analyticsSource as SourceId, requestedWindow, signal),
    analyticsSource !== null,
  );
  const anomalyResult = useObservation(
    `overview-anomalies:${analyticsSource ?? 'none'}`,
    signal => loadAnomalies(analyticsSource as SourceId, signal),
    analyticsSource !== null,
  );
  const analyticsData = analytics.result.status === 'ready' ? analytics.result.data : null;
  const anomalyRows = anomalyResult.result.status === 'ready' ? anomalyResult.result.data.windows : [];
  const anomalyScored = anomalyRows.filter(row => row.status === 'scored');
  const anomalyFlagged = anomalyRows.filter(row => row.isAnomaly === true);
  const anomalyWarmup = anomalyRows.filter(row => row.status === 'insufficient_baseline').length;
  const latestAnomaly = anomalyScored[anomalyScored.length - 1] ?? null;
  const analyticsBars: Bar[] = analyticsData ? analyticsData.windows.map(row => ({
    label: analyticsData.windowMinutes >= 60 ? row.start.slice(5, 10) : row.start.slice(11, 16),
    value: row.count,
  })) : [];
  const windowText = requestedWindow === 60 ? '1 hour' : `${requestedWindow} min`;

  return (
    <div className="stack">
      <div className="related-links small">
        <span className="muted">Related evidence:</span>
        <a className="link" href="#quarantine">Quarantine</a>
        <a className="link" href="#quality">Data quality</a>
        <a className="link" href="#consumers">Consumer &amp; recovery</a>
      </div>
      <div className="metrics">
        <div className="metric">
          <div className="muted small">Silver records retained</div>
          <div className="num">{formatCount(data.eventCount)}</div>
          <div className="muted small">{data.eventCount === null ? 'Not reported by the API' : 'Rows in the events table'}</div>
        </div>
        <div className="metric">
          <div className="muted small">Recorded minute windows</div>
          <div className="num">{data.windows.length.toLocaleString()}</div>
          <div className="muted small">{span === 0 ? 'Single window' : `Distinct minutes spanning ${span.toLocaleString()} min of event time`}</div>
        </div>
        <div className="metric">
          <div className="muted small">Quarantined</div>
          <div className="num">{formatCount(data.quarantineCount)}</div>
          <div className="muted small">{data.quarantineCount === null ? 'Not reported by the API' : 'Records rejected before Silver'}</div>
        </div>
      </div>
      {data.eventCount === 0 && data.windows.length > 0 && <p className="state-note empty" role="status">The events table is empty while {data.windows.length.toLocaleString()} minute windows are recorded. These tiles read different tables (retained records vs event-time aggregates) and can diverge when a projection is seeded directly or partially retained. The chart below totals the recorded minute counts, not the events table.</p>}

      <Panel title="Event activity" aside={<div className="seg" role="group" aria-label="Time range">
        {RANGES.map(item => {
          const enabled = supported.some(s => s.label === item.label);
          return <button key={item.label} className={range === item.label ? 'active' : ''} aria-pressed={range === item.label} disabled={!enabled} title={enabled ? undefined : 'No recorded data covers this range'} aria-label={enabled ? undefined : `${item.label} range (disabled: no recorded data covers this range)`} onClick={() => setRequested(item.label)}>{item.label}</button>;
        })}
      </div>}>
        <p className="small muted">Event-time counts per minute, recorded by the pipeline. Stored counts, not current throughput. Ranges with no recorded minute are disabled.</p>
        {data.windows.length === 0
          ? <p className="state-note empty">No windows have been recorded yet. The chart appears after the pipeline records its first event minute.</p>
          : bars.length === 0
            ? <p className="state-note empty">No recorded windows fall inside the {range} range.</p>
            : <><ColumnChart bars={bars} unit={rangeText} axisTitle={`Event minute (UTC) · ${rangeText}`} /><ChartTable caption={`Counts per minute, ${rangeText}`} bars={bars} /></>}
        {data.windows.length > 0 && <p className="small muted">Plotting {bars.length.toLocaleString()} recorded minute{bars.length === 1 ? '' : 's'} ({rangeText}) of {total.toLocaleString()} counted events.</p>}
      </Panel>

      <Panel title="Analytics configuration">
        <div className="row">
          <label className="small muted" htmlFor="analytics-source">Source</label>
          <select id="analytics-source" value={analyticsSource ?? ''} disabled={configured.length === 0}
            title={configured.length === 0 ? 'No source is configured yet; add one in the Source Inspector' : undefined}
            aria-label={configured.length === 0 ? 'Source (disabled: no source is configured)' : undefined}
            onChange={e => setRequestedSource((e.target.value || null) as SourceId | null)}>
            {configured.length === 0 && <option value="">No configured sources</option>}
            {configured.map(id => <option key={id} value={id}>{sourceName(id)}</option>)}
          </select>
          <label className="small muted" htmlFor="analytics-window">Window</label>
          <select id="analytics-window" value={requestedWindow}
            onChange={e => setRequestedWindow(Number(e.target.value) as WindowMinutes)}>
            {WINDOW_MINUTES.map(minutes => <option key={minutes} value={minutes}>{minutes === 60 ? '1 hour' : `${minutes} min`}</option>)}
          </select>
        </div>
        <p className="small muted">Recorded event-time counts aggregated into the chosen window. Stored counts, not current throughput; missing minutes are not treated as zero.</p>

        {sourceOptions.result.status === 'loading' && <State kind="loading">Reading configured sources…</State>}
        {sourceOptions.result.status === 'error' && <State kind="error">Configured sources could not be read, so analytics cannot be selected.</State>}
        {sourceOptions.result.status === 'ready' && configured.length === 0 && <State kind="empty">No source is configured. Add one in the Source Inspector, then return here.</State>}
        {analyticsSource && analytics.result.status === 'loading' && <State kind="loading">Reading recorded analytics for this source…</State>}
        {analyticsSource && analytics.result.status === 'error' && <State kind="error">Analytics could not be read. This is not a zero-event result.</State>}
        {analyticsData && <>
          <div className="metrics">
            <div className="metric">
              <div className="muted small">Measured event rate</div>
              <div className="num" data-testid="analytics-rate">{analyticsData.ratePerMinute === null ? '—' : analyticsData.ratePerMinute.toFixed(2)}</div>
              <div className="muted small">Recorded events per observed minute</div>
            </div>
            <div className="metric">
              <div className="muted small">Recorded events</div>
              <div className="num" data-testid="analytics-total">{analyticsData.totalEvents.toLocaleString()}</div>
              <div className="muted small">Deduplicated Silver records in the stored windows</div>
            </div>
            <div className="metric">
              <div className="muted small">Observed windows</div>
              <div className="num" data-testid="analytics-windows">{analyticsData.observedWindows.toLocaleString()}</div>
              <div className="muted small">{analyticsData.observedMinutes.toLocaleString()} recorded minutes, not zero-filled</div>
            </div>
          </div>
          {analyticsBars.length === 0
            ? <State kind="empty">No recorded minutes exist for this source, so the rate is unknown. This is not a zero-event result.</State>
            : <><ColumnChart bars={analyticsBars} unit={windowText} axisTitle={`Recorded events per ${windowText} (UTC)`} /><ChartTable caption={`Recorded events per ${windowText}`} bars={analyticsBars} /></>}
          <p className="small muted">{sourceName(analyticsData.source)} · {windowText} windows · projected from stored 1-minute counts.</p>
        </>}
      </Panel>

      <Panel title="Anomaly evidence">
        {analyticsSource === null
          ? <State kind="empty">Select a configured source to read anomaly evidence.</State>
          : anomalyResult.result.status === 'loading'
            ? <State kind="loading">Reading anomaly scores…</State>
            : anomalyResult.result.status === 'error'
              ? <State kind="error">Anomaly evidence unavailable. This is not “no anomalies”.</State>
              : <>
                <div className="metrics">
                  <div className="metric">
                    <div className="muted small">Latest score</div>
                    <div className="num" data-testid="anomaly-latest-score">{latestAnomaly === null || latestAnomaly.score === null ? '—' : latestAnomaly.score.toFixed(2)}</div>
                    <div className="muted small">Absolute score ≥ <span data-testid="anomaly-threshold">{anomalyResult.result.data.threshold}</span> is flagged</div>
                  </div>
                  <div className="metric">
                    <div className="muted small">Flagged windows</div>
                    <div className={`num ${anomalyFlagged.length ? 'degraded' : 'healthy'}`} data-testid="anomaly-flagged">{anomalyFlagged.length}</div>
                    <div className="muted small">Of {anomalyScored.length} scored windows</div>
                  </div>
                  <div className="metric">
                    <div className="muted small">Warm-up</div>
                    <div className="num" data-testid="anomaly-warmup">{anomalyWarmup}</div>
                    <div className="muted small">First {anomalyResult.result.data.baselineMin} observed windows are unscored</div>
                  </div>
                </div>
                <p className="small muted">The frozen detector scores native 1-minute windows; the window control above changes only the analytics aggregation and never the detector.</p>
                {analyticsSource && anomalyFlagged.length === 0
                  ? <State kind="empty">No window is flagged in the recorded data. Absence of a flag is not proof of health.</State>
                  : <table className="data-table">
                    <caption className="visually-hidden">Flagged anomaly windows for the selected source</caption>
                    <thead><tr><th scope="col">Window (UTC)</th><th scope="col">Count</th><th scope="col">Score</th><th scope="col">State</th></tr></thead>
                    <tbody>{anomalyFlagged.slice().reverse().map(row => <tr key={row.minute}>
                      <th scope="row">{row.minute}</th><td className="num">{row.count}</td><td className="num">{row.score?.toFixed(2)}</td><td><StatusTag status="degraded" word="Flagged" /></td>
                    </tr>)}</tbody>
                  </table>}
              </>}
      </Panel>

      <Panel title="Sources">
        <div className="src-line">
          <span className="src-name">{sourceName(data.sourceLabel)}</span>
          <span className="small muted">source id: {data.sourceLabel}</span>
        </div>
        <Kv label="Transport">{'Not reported by this API'}</Kv>
        <Kv label="Overall probe status"><StatusTag status={overall} word={data.overall} /></Kv>
        <Kv label="Last ingest">{data.latestIngest ?? 'Never recorded'}</Kv>
        <p className="small muted">Source liveness is not established by these probes; see <button className="link" onClick={onOpenPipeline}>Pipeline Health</button>.</p>
      </Panel>

      <Panel title="Pipeline health" aside={<button className="link small" onClick={onOpenPipeline}>Open Pipeline Health</button>}>
        {probe.length > 0
          ? <>
            <div className="health-summary">
              {(['green', 'amber', 'red', 'grey'] as HealthStatus[]).map(status => <StatusTag key={status} status={TONE[status].status} word={`${probeCounts[status].toLocaleString()} ${TONE[status].word}`} />)}
            </div>
            <p className="small muted">Probe-derived component states from the current health snapshot. Grey means unknown or not monitored, never failure.</p>
          </>
          : <p className="small muted">{health.status === 'error' ? 'The health snapshot could not be read.' : health.status === 'loading' ? 'Reading the health snapshot…' : 'This snapshot has no probe-derived component states.'}</p>}
      </Panel>

      <details className="secondary">
        <summary>Provenance and data mode</summary>
        <div className="secondary-body">
          <Kv label="Recorded mode">{data.mode === 'unspecified' ? 'Not reported' : data.mode} <span className="muted small">(provenance assert, unverified)</span></Kv>
          <Kv label="Replay">Unknown</Kv>
          <Kv label="Delivery">No end-to-end guarantee established</Kv>
          <Kv label="Attribution"><span className="small">{data.attribution}</span></Kv>
          <Kv label="Consumer"><StatusTag status={statusFromProbe(data.consumer.status)} word={data.consumer.status.replaceAll('_', ' ')} /></Kv>
          <p className="small muted">Probe tones: {['projection', 'broker', 'source', 'consumer'].map(k => `${k} ${probeTone((data as unknown as Record<string, { status: string }>)[k].status)}`).join(' · ')}</p>
        </div>
      </details>
    </div>
  );
}
