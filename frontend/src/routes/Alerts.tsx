import { loadAnomalies, sources } from '../observations';
import type { SourceId } from '../observations';
import { useObservation } from '../useObservation';
import { Kv, Panel, StatusTag, State } from '../components';

export function Alerts({ source, setSource }: { source: SourceId; setSource: (s: SourceId) => void }) {
  const anomalies = useObservation(source, signal => loadAnomalies(source, signal));
  const rows = anomalies.result.status === 'ready' ? anomalies.result.data.windows : [];
  const flagged = rows.filter(row => row.isAnomaly === true);
  const scored = rows.filter(row => row.status === 'scored');

  return (
    <div className="stack">
      <div className="row">
        <label className="small muted" htmlFor="alert-source">Source</label>
        <select id="alert-source" value={source} onChange={e => setSource(e.target.value as SourceId)}>
          {sources.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>

      {anomalies.result.status === 'loading' && <Panel title="Anomaly evidence"><State kind="loading">Loading anomaly scores…</State></Panel>}
      {anomalies.result.status === 'error' && <Panel title="Anomaly evidence"><State kind="error">Alert evidence unavailable. This is not “no alerts”.</State><button className="action" onClick={anomalies.retry}>Retry</button></Panel>}
      {anomalies.result.status === 'ready' && <>
        <div className="metrics">
          <div className="metric"><div className="muted small">Flagged windows</div><div className={`num ${flagged.length ? 'degraded' : 'healthy'}`}>{flagged.length}</div><div className="muted small">Absolute score ≥ {anomalies.result.data.threshold}</div></div>
          <div className="metric"><div className="muted small">Scored windows</div><div className="num">{scored.length}</div><div className="muted small">Of {rows.length} observed</div></div>
          <div className="metric"><div className="muted small">Unscored</div><div className="num">{rows.length - scored.length}</div><div className="muted small">Insufficient baseline or zero MAD</div></div>
        </div>

        <Panel title="Flagged windows">
          {rows.length === 0 && <State kind="empty">No observed windows for this source, so nothing could be scored. This is not an all-clear.</State>}
          {rows.length > 0 && flagged.length === 0 && <State kind="empty">No window is flagged in the recorded data. Absence of a flag is not proof of health.</State>}
          {flagged.length > 0 && <div className="rows" role="table" aria-label="Flagged anomaly windows">
            <div className="row-head" role="row"><span role="columnheader">Window (UTC)</span><span role="columnheader">Count</span><span role="columnheader">Score</span><span role="columnheader">State</span></div>
            {flagged.slice().reverse().map(row => <div className="row-item" role="row" key={row.minute}>
              <span>{row.minute}</span><span className="num">{row.count}</span><span className="num">{row.score?.toFixed(2)}</span><span><StatusTag status="degraded" word="Flagged" /></span>
            </div>)}
          </div>}
        </Panel>

        <div className="split">
          <Panel title="Method">
            <Kv label="Method">{'Rolling median absolute deviation over observed windows'}</Kv>
            <Kv label="Threshold">{anomalies.result.data.threshold}</Kv>
            <Kv label="Baseline">{`${anomalies.result.data.baselineMin}–${anomalies.result.data.baselineLimit} prior observed windows`}</Kv>
            <Kv label="Calibration">Uncalibrated heuristic, not a probability</Kv>
          </Panel>
          <Panel title="What this screen cannot show">
            <ul className="bullets">
              <li>Persisted alert records, acknowledgement or alert history: no such endpoint exists.</li>
              <li>Missing minutes are not treated as zero; late events can change earlier scores.</li>
              <li>Zero MAD and insufficient baseline windows are unscored, not healthy.</li>
            </ul>
          </Panel>
        </div>
      </>}
    </div>
  );
}
