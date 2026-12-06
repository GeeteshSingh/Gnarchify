import { useMemo, useState } from 'react';
import type { Projection } from '../projection';
import { Bar, ChartTable, ColumnChart, Kv, Panel, StatusTag, statusFromProbe } from '../components';
import { probeTone } from '../tones.ts';

const RANGES = [{ label: '1H', minutes: 60 }, { label: '6H', minutes: 360 }, { label: '24H', minutes: 1440 }];

function toBars(windows: Projection['windows'], minutes: number): Bar[] {
  const cutoff = Math.max(...windows.map(w => Date.parse(w.minute))) - minutes * 60_000;
  return windows
    .filter(w => Date.parse(w.minute) >= cutoff)
    .sort((a, b) => Date.parse(a.minute) - Date.parse(b.minute))
    .map(w => ({ label: w.minute.slice(11, 16), value: w.count }));
}

export function Overview({ data, onOpenPipeline }: { data: Projection; onOpenPipeline: () => void }) {
  const span = useMemo(() => {
    if (data.windows.length === 0) return 0;
    const times = data.windows.map(w => Date.parse(w.minute));
    return Math.round((Math.max(...times) - Math.min(...times)) / 60_000);
  }, [data.windows]);
  const supported = RANGES.filter(range => range.minutes <= Math.max(span, 0) + 1);
  const [range, setRange] = useState(supported[supported.length - 1]?.label ?? '24H');
  const bars = useMemo(() => toBars(data.windows, RANGES.find(r => r.label === range)?.minutes ?? 1440), [data.windows, range]);
  const total = data.windows.reduce((sum, w) => sum + w.count, 0);
  const overall = data.overall === 'ok' ? 'healthy' : 'degraded';

  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric">
          <div className="muted small">Stored observations</div>
          <div className="num">{data.eventCount ?? '—'}</div>
          <div className="muted small">{data.eventCount === null ? 'Not reported by the API' : 'Deduplicated Silver records'}</div>
        </div>
        <div className="metric">
          <div className="muted small">Event windows</div>
          <div className="num">{data.windows.length}</div>
          <div className="muted small">{span === 0 ? 'Single window' : `Spanning ${span} min of event time`}</div>
        </div>
        <div className="metric">
          <div className="muted small">Quarantined</div>
          <div className="num">{data.quarantineCount ?? '—'}</div>
          <div className="muted small">{data.quarantineCount === null ? 'Not reported by the API' : 'Records rejected before Silver'}</div>
        </div>
      </div>

      <Panel title="Event activity" aside={<div className="seg" role="group" aria-label="Time range">
        {RANGES.map(item => {
          const enabled = supported.some(s => s.label === item.label);
          return <button key={item.label} className={range === item.label ? 'active' : ''} aria-pressed={range === item.label} disabled={!enabled} title={enabled ? undefined : 'No recorded data covers this range'} onClick={() => setRange(item.label)}>{item.label}</button>;
        })}
      </div>}>
        <p className="small muted">Event-time counts per minute, recorded by the pipeline. Stored counts, not current throughput.</p>
        {supported.length === 0
          ? <p className="state-note empty">No windows recorded, so no range can be offered. Ranges appear once data spans them.</p>
          : <><ColumnChart bars={bars} unit={range} /><ChartTable caption={`Counts per minute, last ${range}`} bars={bars} /></>}
      </Panel>

      <div className="split">
        <Panel title="Sources">
          <Kv label="Source">{data.sourceLabel}</Kv>
          <Kv label="Transport">{'Not reported by this API'}</Kv>
          <Kv label="Overall probe status"><StatusTag status={overall} word={data.overall} /></Kv>
          <Kv label="Last ingest">{data.latestIngest ?? 'Never recorded'}</Kv>
          <p className="small muted">Source liveness is not established by these probes; see <button className="link" onClick={onOpenPipeline}>Pipeline Health</button>.</p>
        </Panel>
        <Panel title="Provenance">
          <Kv label="Recorded mode">{data.mode} <span className="muted small">(operator assert, unverified)</span></Kv>
          <Kv label="Replay">Unknown</Kv>
          <Kv label="Delivery">No end-to-end guarantee established</Kv>
          <Kv label="Attribution"><span className="small">{data.attribution}</span></Kv>
          <Kv label="Consumer"><StatusTag status={statusFromProbe(data.consumer.status)} word={data.consumer.status.replaceAll('_', ' ')} /></Kv>
          <p className="small muted">Probe tones: {['projection', 'broker', 'source', 'consumer'].map(k => `${k} ${probeTone((data as unknown as Record<string, { status: string }>)[k].status)}`).join(' · ')}</p>
        </Panel>
      </div>
    </div>
  );
}
