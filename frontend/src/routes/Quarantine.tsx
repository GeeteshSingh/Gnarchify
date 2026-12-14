import { Panel, State, StatusTag, Kv } from '../components';
import { useObservation } from '../useObservation';
import { loadDeadLetters, reasonCounts } from '../workspace';

const number = (value: number | null) => (value === null ? 'not measured' : value.toLocaleString());

export function Quarantine() {
  const { result, retry } = useObservation('v3-dead-letters', loadDeadLetters);
  const data = result.status === 'ready' ? result.data : null;
  const reasons = data ? reasonCounts(data.entries) : [];

  return <div className="stack" data-endpoint="/api/v3/dead-letters">
    <Panel title="Rejected records" aside={<span className="small muted">Source: GET /api/v3/dead-letters</span>}>
      {result.status === 'loading' && <State kind="loading">Reading quarantine records from the local projection…</State>}
      {result.status === 'error' && <><State kind="error">Quarantine counts could not be read. This is not “nothing was rejected”.</State><button className="action" onClick={retry}>Retry</button></>}
      {data && <>
        <div className="metrics">
          <div className="metric"><div className="muted small">Rejected records</div><div className="num" data-testid="dlq-total">{number(data.total)}</div><div className="muted small">Rows in the quarantine table</div></div>
          <div className="metric"><div className="muted small">Shown on this page</div><div className="num" data-testid="dlq-returned">{number(data.returned)}</div><div className="muted small">Bounded to the endpoint’s page size</div></div>
          <div className="metric"><div className="muted small">Distinct reason codes</div><div className="num" data-testid="dlq-reasons">{reasons.length}</div><div className="muted small">Code only; no raw payloads</div></div>
        </div>
        {data.total !== null && data.returned < data.total && <p className="small muted">Showing the first {data.returned} of {number(data.total)}; the endpoint pages by offset.</p>}
        {data.entries.length === 0
          ? <State kind="empty">No quarantined records are recorded. This is a measured zero, not a missing value; a rejected record would appear here with its reason code.</State>
          : <>
            <h3 className="small">Reasons</h3>
            <div className="reason-list">{reasons.map(item => <div className="reason-row" key={item.reason}><span className="num">{item.count.toLocaleString()}</span><span className="tag unknown"><span aria-hidden="true" className="tag-icon">?</span>{item.reason}</span></div>)}</div>
            <div className="table-scroll" role="region" aria-label="Quarantined records" tabIndex={0}>
              <table className="data-table">
                <caption className="visually-hidden">Quarantined records from the local projection</caption>
                <thead><tr><th scope="col">Source</th><th scope="col">Topic</th><th scope="col">Partition</th><th scope="col">Offset</th><th scope="col">Reason</th><th scope="col">Digest</th></tr></thead>
                <tbody>{data.entries.map(entry => <tr key={`${entry.topic}-${entry.partition}-${entry.offset}`}>
                  <th scope="row">{entry.source}</th><td>{entry.topic}</td><td className="num">{entry.partition ?? '—'}</td><td className="num">{entry.offset ?? '—'}</td><td>{entry.reason}</td><td className="num hash">{entry.digest ?? 'not exposed'}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </>}
        <div className="dense small">
          {data.limitations.map(item => <Kv key={item} label="Limitation">{item}</Kv>)}
          <Kv label="Content trust">Untrusted data; reason codes only, never rendered as instructions.</Kv>
        </div>
      </>}
    </Panel>
  </div>;
}
