import { useMemo, useState } from 'react';
import type { Projection } from '../projection';
import { Bar, ChartTable, ColumnChart, Kv, Panel, StatusTag, statusFromProbe } from '../components';
import { sourceName } from '../observations';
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

  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric">
          <div className="muted small">Stored observations</div>
          <div className="num">{formatCount(data.eventCount)}</div>
          <div className="muted small">{data.eventCount === null ? 'Not reported by the API' : 'Deduplicated Silver records'}</div>
        </div>
        <div className="metric">
          <div className="muted small">Event windows</div>
          <div className="num">{data.windows.length.toLocaleString()}</div>
          <div className="muted small">{span === 0 ? 'Single window' : `Spanning ${span.toLocaleString()} min of event time`}</div>
        </div>
        <div className="metric">
          <div className="muted small">Quarantined</div>
          <div className="num">{formatCount(data.quarantineCount)}</div>
          <div className="muted small">{data.quarantineCount === null ? 'Not reported by the API' : 'Records rejected before Silver'}</div>
        </div>
      </div>

      <Panel title="Event activity" aside={<div className="seg" role="group" aria-label="Time range">
        {RANGES.map(item => {
          const enabled = supported.some(s => s.label === item.label);
          return <button key={item.label} className={range === item.label ? 'active' : ''} aria-pressed={range === item.label} disabled={!enabled} title={enabled ? undefined : 'No recorded data covers this range'} onClick={() => setRequested(item.label)}>{item.label}</button>;
        })}
      </div>}>
        <p className="small muted">Event-time counts per minute, recorded by the pipeline. Stored counts, not current throughput.</p>
        {data.windows.length === 0
          ? <p className="state-note empty">No windows have been recorded yet. The chart appears after the pipeline records its first event minute.</p>
          : bars.length === 0
            ? <p className="state-note empty">No recorded windows fall inside the {range} range.</p>
            : <><ColumnChart bars={bars} unit={rangeText} axisTitle={`Event minute (UTC) · ${rangeText}`} /><ChartTable caption={`Counts per minute, ${rangeText}`} bars={bars} /></>}
        {data.windows.length > 0 && <p className="small muted">Plotting {bars.length.toLocaleString()} recorded minute{bars.length === 1 ? '' : 's'} ({rangeText}) of {total.toLocaleString()} events.</p>}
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
          <Kv label="Recorded mode">{data.mode} <span className="muted small">(operator assert, unverified)</span></Kv>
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
