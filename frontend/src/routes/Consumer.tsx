import React from 'react';
import { Panel, State, StatusTag, Kv } from '../components';
import { useObservation } from '../useObservation';
import { loadConsumerLag, loadRecovery } from '../workspace';

type Cell = string | number | null;

function RecordTable({ caption, rows }: { caption: string; rows: Record<string, Cell>[] }) {
  const keys: string[] = [];
  for (const row of rows) for (const key of Object.keys(row)) if (!keys.includes(key) && keys.length < 6) keys.push(key);
  return <div className="table-scroll" role="region" aria-label="Lag and recovery evidence" tabIndex={0}>
    <table className="data-table">
      <caption className="visually-hidden">{caption}</caption>
      <thead><tr>{keys.map(key => <th scope="col" key={key}>{key.replaceAll('_', ' ')}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index}>{keys.map(key => <td key={key} className={typeof row[key] === 'number' ? 'num' : 'small'}>{row[key] === null || row[key] === undefined ? 'not measured' : String(row[key])}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}

function Notes({ children }: { children: React.ReactNode }) {
  return <p className="small muted">{children}</p>;
}

export function Consumer() {
  const lag = useObservation('v3-consumer-lag', loadConsumerLag);
  const recovery = useObservation('v3-recovery', loadRecovery);
  const lagData = lag.result.status === 'ready' ? lag.result.data : null;
  const recoveryData = recovery.result.status === 'ready' ? recovery.result.data : null;

  return <div className="stack">
    <Panel title="Consumer group lag" aside={<span className="small muted">Source: GET /api/v3/consumer-lag</span>}>
      {lag.result.status === 'loading' && <State kind="loading">Reading consumer lag evidence…</State>}
      {lag.result.status === 'error' && <><State kind="error">Consumer lag could not be read. This is not zero lag.</State><button className="action" onClick={lag.retry}>Retry</button></>}
      {lagData && (lagData.available === false
        ? <div data-testid="lag-not-measured"><State kind="empty">Not measured: {lagData.reason}. No lag number is shown rather than a guess.</State></div>
        : <>
          <div className="metrics">
            <div className="metric"><div className="muted small">Consumer group</div><div className="num small-num" data-testid="lag-group">{lagData.group ?? 'not measured'}</div><div className="muted small">Group named in the evidence</div></div>
            <div className="metric"><div className="muted small">Partitions</div><div className="num" data-testid="lag-partitions">{lagData.partitions.length.toLocaleString()}</div><div className="muted small">Rows of lag evidence returned</div></div>
            <div className="metric"><div className="muted small">Observed at</div><div className="num small-num" data-testid="lag-observed">{lagData.observedAt ?? 'not measured'}</div><div className="muted small">Time the evidence was captured</div></div>
          </div>
          <Kv label="Basis">{lagData.basis ?? 'not measured'}</Kv>
          <Notes>Last committed offset and lag are only shown where the recorded evidence carries them. Missing fields read “not measured”.</Notes>
          {lagData.partitions.length === 0
            ? <State kind="empty">The endpoint is available but returned no partition rows.</State>
            : <RecordTable caption="Consumer lag by partition" rows={lagData.partitions} />}
          <div className="dense small">{lagData.limitations.map(item => <Kv key={item} label="Limitation">{item}</Kv>)}</div>
        </>)}
    </Panel>

    <Panel title="Recovery and checkpoints" aside={<span className="small muted">Source: GET /api/v3/recovery</span>}>
      {recovery.result.status === 'loading' && <State kind="loading">Reading recovery evidence…</State>}
      {recovery.result.status === 'error' && <><State kind="error">Recovery evidence could not be read. This is not “no recoveries”.</State><button className="action" onClick={recovery.retry}>Retry</button></>}
      {recoveryData && (recoveryData.available === false
        ? <div data-testid="recovery-not-measured"><State kind="empty">Not measured: {recoveryData.reason}. No recovery history is shown rather than a guess.</State></div>
        : recoveryData.recoveries.length === 0
          ? <State kind="empty">The endpoint is available and recorded no recovery events.</State>
          : <><div className="row"><StatusTag status="healthy" word={`${recoveryData.recoveries.length} recorded`} /></div>
            <RecordTable caption="Recorded recovery events" rows={recoveryData.recoveries} />
            <div className="dense small">{recoveryData.limitations.map(item => <Kv key={item} label="Limitation">{item}</Kv>)}</div></>)}
    </Panel>
  </div>;
}
