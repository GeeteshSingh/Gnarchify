import { Panel, State, StatusTag, Kv } from '../components';
import { useObservation } from '../useObservation';
import { loadDataQuality, qualityExpectations } from '../workspace';

const number = (value: number | null) => (value === null ? 'not measured' : value.toLocaleString());

export function Quality() {
  const { result, retry } = useObservation('v3-data-quality', loadDataQuality);
  const data = result.status === 'ready' ? result.data : null;
  const expectations = data ? qualityExpectations(data) : [];

  return <div className="stack" data-endpoint="/api/v3/data-quality">
    <Panel title="Named expectations" aside={<span className="small muted">Source: GET /api/v3/data-quality</span>}>
      {result.status === 'loading' && <State kind="loading">Reading data-quality counters…</State>}
      {result.status === 'error' && <><State kind="error">Quality counters could not be read. Nothing on this page is measured while this is shown.</State><button className="action" onClick={retry}>Retry</button></>}
      {data && <>
        <p className="small muted">Each expectation is decided only by a counter this endpoint returns. A missing counter reads “not measured”, never “pass”.</p>
        <div className="table-scroll" role="region" aria-label="Data-quality counters" tabIndex={0}>
          <table className="data-table expectation-table">
            <caption className="visually-hidden">Named data-quality expectations</caption>
            <thead><tr><th scope="col">Expectation</th><th scope="col">Count</th><th scope="col">Result</th></tr></thead>
            <tbody>{expectations.map(item => <tr key={item.name} data-testid={`expectation-${item.name.replace(/\s+/g, '-').toLowerCase()}`}>
              <th scope="row">{item.name}<div className="small muted">{item.detail}</div></th>
              <td className="num">{number(item.count)}</td>
              <td>{item.pass === null ? <StatusTag status="unknown" word="Not measured" /> : item.pass ? <StatusTag status="healthy" word="Pass" /> : <StatusTag status="failed" word="Fail" />}</td>
            </tr>)}</tbody>
          </table>
        </div>

        <div className="metrics">
          <div className="metric"><div className="muted small">Events retained</div><div className="num" data-testid="quality-events">{number(data.totalEvents)}</div><div className="muted small">Rows in the events table</div></div>
          <div className="metric"><div className="muted small">Quarantined total</div><div className="num" data-testid="quality-quarantined">{number(data.quarantinedTotal)}</div><div className="muted small">Records rejected before Silver</div></div>
          <div className="metric"><div className="muted small">Total retriable errors</div><div className="num" data-testid="quality-retriable">{number(data.totalRetriable)}</div><div className="muted small">Consumer retries since start</div></div>
        </div>

        <h3 className="small">Quarantine reason codes</h3>
        {data.reasons.length === 0
          ? <State kind="empty">No quarantine reason codes are recorded. That is the endpoint’s measured result.</State>
          : <div className="table-scroll" role="region" aria-label="Data-quality counters" tabIndex={0}><table className="data-table">
              <caption className="visually-hidden">Counts by quarantine reason code</caption>
              <thead><tr><th scope="col">Reason</th><th scope="col">Count</th></tr></thead>
              <tbody>{data.reasons.map(item => <tr key={item.reason}><th scope="row">{item.reason}</th><td className="num">{item.count.toLocaleString()}</td></tr>)}</tbody>
            </table></div>}

        <div className="dense small">
          <Kv label="Source of truth">GET /api/v3/data-quality</Kv>
          {data.limitations.map(item => <Kv key={item} label="Limitation">{item}</Kv>)}
        </div>
      </>}
    </Panel>
  </div>;
}
