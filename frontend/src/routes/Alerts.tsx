import { loadAnomalies, sources, sourceName } from '../observations';
import type { SourceId } from '../observations';
import { useObservation } from '../useObservation';
import { AnomalyChart, Bar, ChartTable, Kv, Panel, StatusTag, State } from '../components';

export function Alerts({ source, setSource }: { source: SourceId; setSource: (s: SourceId) => void }) {
  const anomalies = useObservation(source, signal => loadAnomalies(source, signal));
  const rows = anomalies.result.status === 'ready' ? anomalies.result.data.windows : [];
  const flagged = rows.filter(row => row.isAnomaly === true);
  const scored = rows.filter(row => row.status === 'scored');
  const threshold = anomalies.result.status === 'ready' ? anomalies.result.data.threshold : null;
  const points = scored.map(row => ({ label: row.minute.slice(11, 16), score: row.score as number, flagged: row.isAnomaly === true, count: row.count }));
  const scoreBars: Bar[] = points.map(point => ({ label: point.label, value: Number(point.score.toFixed(2)) }));

  return (
    <div className="stack">
      <div className="row">
        <label className="small muted" htmlFor="alert-source">Source</label>
        <select id="alert-source" value={source} onChange={e => setSource(e.target.value as SourceId)}>
          {sources.map(s => <option key={s} value={s}>{sourceName(s)}</option>)}
        </select>
        <span className="small muted">Source id: <span className="hash">{source}</span></span>
      </div>

      {anomalies.result.status === 'loading' && <Panel title="Anomaly evidence"><State kind="loading">Loading anomaly scores…</State></Panel>}
      {anomalies.result.status === 'error' && <Panel title="Anomaly evidence"><State kind="error">Alert evidence unavailable. This is not “no alerts”.</State><button className="action" onClick={anomalies.retry}>Retry</button></Panel>}
      {anomalies.result.status === 'ready' && <>
        <div className="metrics">
          <div className="metric"><div className="muted small">Flagged windows</div><div className={`num ${flagged.length ? 'degraded' : 'healthy'}`}>{flagged.length}</div><div className="muted small">Absolute score ≥ {anomalies.result.data.threshold}</div></div>
          <div className="metric"><div className="muted small">Scored windows</div><div className="num">{scored.length}</div><div className="muted small">Of {rows.length} observed</div></div>
          <div className="metric"><div className="muted small">Unscored</div><div className="num">{rows.length - scored.length}</div><div className="muted small">Insufficient baseline or zero MAD</div></div>
        </div>
        <p className="small muted">An <strong>unscored window</strong> is an event-time minute the detector leaves without a score because there are too few earlier windows to form a baseline or the baseline spread is zero. <strong>MAD</strong> (median absolute deviation) is the robust spread of the baseline window counts; when it is zero, no score can be computed, so the window stays unscored.</p>
        <Panel title="Anomaly score against the threshold" aside={<span className="small muted">Flagged windows marked in the failure colour</span>}>
          {points.length === 0
            ? <State kind="empty">{rows.length === 0 ? 'No observed windows for this source, so nothing could be scored. This is not an all-clear.' : 'No window has a usable baseline yet, so no score is plotted. This is not an all-clear.'}</State>
            : <><AnomalyChart points={points} threshold={threshold ?? 1} /><ChartTable caption="Anomaly score per scored window" bars={scoreBars} /></>}
          <p className="small muted">Bars are the anomaly score of each scored window; the line is the absolute-score threshold. Observed counts are in the flagged table below and in each bar&apos;s tooltip. Missing minutes are not treated as zero.</p>
        </Panel>

        <Panel title="Flagged windows">
          {rows.length === 0 && <State kind="empty">No observed windows for this source, so nothing could be scored. This is not an all-clear.</State>}
          {rows.length > 0 && flagged.length === 0 && <State kind="empty">No window is flagged in the recorded data. Absence of a flag is not proof of health.</State>}
          {flagged.length > 0 && <table className="data-table">
            <caption className="visually-hidden">Flagged anomaly windows</caption>
            <thead><tr><th scope="col">Window (UTC)</th><th scope="col">Count</th><th scope="col">Score</th><th scope="col">State</th></tr></thead>
            <tbody>{flagged.slice().reverse().map(row => <tr key={row.minute}>
              <th scope="row">{row.minute}</th><td className="num">{row.count}</td><td className="num">{row.score?.toFixed(2)}</td><td><StatusTag status="degraded" word="Flagged" /></td>
            </tr>)}</tbody>
          </table>}
        </Panel>

        <details className="secondary">
          <summary>Method and what this screen cannot show</summary>
          <div className="secondary-body split">
            <div>
              <Kv label="Method">{'Rolling median absolute deviation over observed windows'}</Kv>
              <Kv label="Threshold">{anomalies.result.data.threshold}</Kv>
              <Kv label="Baseline">{`${anomalies.result.data.baselineMin}–${anomalies.result.data.baselineLimit} prior observed windows`}</Kv>
              <Kv label="Calibration">Uncalibrated heuristic, not a probability</Kv>
            </div>
            <ul className="bullets">
              <li>Persisted alert records, acknowledgement or alert history: no such endpoint exists.</li>
              <li>Missing minutes are not treated as zero; late events can change earlier scores.</li>
              <li>Zero MAD and insufficient baseline windows are unscored, not healthy.</li>
            </ul>
          </div>
        </details>
      </>}
    </div>
  );
}
