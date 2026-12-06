import { loadClassification, loadUsgs, sources, sourceName, reasonLabel } from '../observations';
import type { SourceId } from '../observations';
import { loadProjection } from '../projection';
import { useObservation } from '../useObservation';
import { Bar, ChartTable, ColumnChart, Kv, Panel, StatusTag, State } from '../components';
import { OverridePanel } from '../OverridePanel';

export function Inspector({ source, setSource }: { source: SourceId; setSource: (s: SourceId) => void }) {
  const classification = useObservation(source, signal => loadClassification(source, signal));
  const windows = useObservation(source, signal => loadProjection(signal));
  const usgs = useObservation('usgs', loadUsgs, source === 'usgs.earthquake.summary');

  const bars: Bar[] = windows.result.status === 'ready'
    ? windows.result.data.windows.slice(0, 60).reverse().map(w => ({ label: w.minute.slice(11, 16), value: w.count }))
    : [];

  return (
    <div className="stack">
      <div className="row">
        <label className="small muted" htmlFor="source-select">Source</label>
        <select id="source-select" value={source} onChange={e => setSource(e.target.value as SourceId)}>
          {sources.map(s => <option key={s} value={s}>{sourceName(s)}</option>)}
        </select>
        <span className="small muted">{source}</span>
      </div>

      <Panel title="Workload classification" aside={<StatusTag status="unknown" word="Instantaneous sample" />}>
        {classification.result.status === 'loading' && <State kind="loading">Loading classification…</State>}
        {classification.result.status === 'error' && <><State kind="error">Classification unavailable.</State><button className="action" onClick={classification.retry}>Retry</button></>}
        {classification.result.status === 'ready' && <>
          <div className="verdict-row">
            <span className="verdict verdict-xl">{classification.result.data.label}</span>
            <span className="muted num-small">{classification.result.data.label === 'UNKNOWN' ? 'confidence n/a' : `confidence ${classification.result.data.score.toFixed(2)} · uncalibrated heuristic`}</span>
          </div>
          <div className="verdict-facts">
            <Kv label="Reason">{reasonLabel(classification.result.data.reason)} <span className="small muted">({classification.result.data.reason})</span></Kv>
            <Kv label="Evaluated at">{classification.result.data.evaluatedAt}</Kv>
            <Kv label="Sample">{`${classification.result.data.sampleSize} of 1000 deduplicated ingest timestamps`}</Kv>
          </div>
          <p className="small muted">A single instantaneous sample with no hysteresis or history. It is not a source-health signal and does not control connections.</p>
        </>}
      </Panel>

      <Panel title="Delivery">
        <div className="dense">
          <Kv label="Transport">{source === 'wikimedia.recentchange' ? 'Server-sent events (SSE)' : source === 'usgs.earthquake.summary' ? 'HTTP polling (USGS GeoJSON)' : 'File upload (CSV spool)'}</Kv>
          <Kv label="Observed arrival pattern">{'Not established by this API'}</Kv>
          <Kv label="Connection state">{'Unknown: no transport probe is exposed'}</Kv>
          <p className="small muted">Transport is a documented adapter fact, not a live connection check.</p>
        </div>
      </Panel>

      <Panel title="Event-time window counts" aside={<span className="small muted">Counts grouped by each event&apos;s own timestamp</span>}>
        {windows.result.status === 'loading' && <State kind="loading">Loading windows…</State>}
        {windows.result.status === 'error' && <><State kind="error">Window counts unavailable.</State><button className="action" onClick={windows.retry}>Retry</button></>}
        {windows.result.status === 'ready' && (bars.length === 0
          ? <State kind="empty">No recorded windows for this source, so no histogram can be drawn.</State>
          : <><ColumnChart bars={bars} unit="recorded minutes" axisTitle="Event minute (UTC) · event-time counts" /><ChartTable caption="Recorded counts per event-time minute" bars={bars} /></>)}
        <p className="small muted">Each bar counts events by the minute of their own event time. This is not an ingest-arrival or inter-arrival measurement; arrival timing is not exposed by this API.</p>
        <p className="small muted">Classification history is not available: the API exposes only the current sample.</p>
      </Panel>

      <OverridePanel source={source} />

      {source === 'usgs.earthquake.summary' && <Panel title="Local USGS poll accounting">
        {usgs.result.status === 'loading' && <State kind="loading">Loading poll accounting…</State>}
        {usgs.result.status === 'error' && <><State kind="error">Poll accounting unavailable.</State><button className="action" onClick={usgs.retry}>Retry</button></>}
        {usgs.result.status === 'ready' && (usgs.result.data.status === 'unknown'
          ? <State kind="empty">Poll state unavailable, so no counters are shown. This is unknown, not zero loss.</State>
          : <>
            <Kv label="Counters since">{usgs.result.data.countersSince ?? 'unknown'}</Kv>
            <Kv label="In-flight batch unresolved">{usgs.result.data.inFlight ? 'Yes' : 'No'}</Kv>
            <Kv label="Attempts / completed">{`${usgs.result.data.attempts} / ${usgs.result.data.completed}`}</Kv>
            <Kv label="Uncertain-loss batches">{usgs.result.data.uncertain}</Kv>
            <Kv label="Potential unacknowledged observations">{usgs.result.data.potential}</Kv>
            <p className="small muted">Local accounting only. Uncertain batches are not lost events; the potential count bounds only observed failed batches, excludes unseen upstream events, and is not a bound on all loss.</p>
          </>)}
      </Panel>}
    </div>
  );
}
