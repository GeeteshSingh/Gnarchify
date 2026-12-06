import { useState } from 'react';
import type { Projection } from '../projection';
import { Kv, Panel, StatusTag, statusFromProbe } from '../components';
import type { Status } from '../components';

type NodeSpec = {
  id: string;
  name: string;
  column: number;
  row: number;
  kind: 'source' | 'transport' | 'store' | 'process' | 'api' | 'client' | 'registry';
};

// Topology follows ADR-001/ADR-003: one SSE/poll source, Kafka, the consumer process and the
// read-only API on SQLite projections. Registry and Gold are listed only as not monitored.
const NODES: NodeSpec[] = [
  { id: 'source', name: 'Sources', column: 0, row: 1, kind: 'source' },
  { id: 'kafka', name: 'Kafka', column: 1, row: 0, kind: 'transport' },
  { id: 'registry', name: 'Schema Registry', column: 1, row: 2, kind: 'registry' },
  { id: 'bronze', name: 'Bronze', column: 2, row: 0, kind: 'store' },
  { id: 'consumer', name: 'Consumer', column: 3, row: 0, kind: 'process' },
  { id: 'silver', name: 'Silver', column: 4, row: 0, kind: 'store' },
  { id: 'gold', name: 'Gold', column: 5, row: 0, kind: 'store' },
  { id: 'api', name: 'FastAPI', column: 6, row: 0, kind: 'api' },
  { id: 'dashboard', name: 'Dashboard', column: 7, row: 0, kind: 'client' },
];

const FLOW: [string, string][] = [['source', 'kafka'], ['kafka', 'bronze'], ['bronze', 'consumer'], ['consumer', 'silver'], ['silver', 'gold'], ['gold', 'api'], ['api', 'dashboard']];
const CONTROL: [string, string][] = [['registry', 'kafka']];

type NodeState = {
  status: Status;
  word: string;
  observedAt: string | null;
  check: string;
  metrics: [string, string][];
  impact: string;
  hypothesis: string | null;
  monitored: boolean;
};

function state(data: Projection): Record<string, NodeState> {
  const source = statusFromProbe(data.source.status);
  const broker = statusFromProbe(data.broker.status);
  const consumer = statusFromProbe(data.consumer.status);
  const projection = statusFromProbe(data.projection.status);
  const base = (status: Status, word: string, observedAt: string | null, check: string, metrics: [string, string][], impact = 'No dependency impact observed', hypothesis: string | null = null): NodeState =>
    ({ status, word, observedAt, check, metrics, impact, hypothesis, monitored: true });

  const nodes: Record<string, NodeState> = {
    source: base(source, data.source.status, data.source.checkedAt, 'Source acknowledgement age probe', [['Rejected total', data.source.rejectedTotal === null ? 'not reported' : String(data.source.rejectedTotal)]]),
    kafka: base(broker, data.broker.status, data.broker.checkedAt, 'Broker metadata reachable over the Kafka protocol', [], 'No dependency impact observed', 'Metadata reachability does not prove topic delivery.'),
    registry: { status: 'unknown', word: 'Not monitored', observedAt: null, check: 'No registry probe is exposed by the API', metrics: [], impact: 'Unknown', hypothesis: null, monitored: false },
    bronze: { status: 'unknown', word: 'Not monitored', observedAt: null, check: 'No per-topic check is exposed by the API', metrics: [], impact: 'Unknown', hypothesis: null, monitored: false },
    consumer: base(consumer, data.consumer.status, data.consumer.checkedAt, 'Consumer loop heartbeat and retriable-error counters written by the consumer process', [['Consecutive retriable errors', data.consumer.consecutiveErrors === null ? 'not reported' : String(data.consumer.consecutiveErrors)], ['Heartbeat age', data.consumer.heartbeatAgeSeconds === null ? 'not reported' : `${data.consumer.heartbeatAgeSeconds} s`]]),
    silver: base(projection, data.projection.status, data.projection.checkedAt, 'Read-only SQLite projection is readable', [['Stored observations', data.eventCount === null ? 'not reported' : String(data.eventCount)], ['Quarantined', data.quarantineCount === null ? 'not reported' : String(data.quarantineCount)]]),
    gold: { status: 'unknown', word: 'Not monitored', observedAt: null, check: 'No Gold materialisation is exposed in V1', metrics: [], impact: 'Unknown', hypothesis: null, monitored: false },
    api: base(projection, data.projection.status, data.projection.checkedAt, 'The HTTP API answered this request and read the projection', []),
    dashboard: base('healthy', 'Loaded', new Date().toISOString(), 'This page loaded and is rendering API responses', [], 'No dependency impact observed', 'Self-reported by the page you are reading.'),
  };

  // A failed upstream marks downstream nodes as dependency-affected, never failed.
  const failed: string[] = NODES.filter(n => nodes[n.id].status === 'failed').map(n => n.id);
  if (failed.length) {
    for (const [from, to] of FLOW) {
      if (!failed.includes(from)) continue;
      for (let id = to; id; id = FLOW.find(([, next]) => next === id)?.[1] ?? '') {
        if (!nodes[id] || nodes[id].status === 'failed') continue;
        const fromName = NODES.find(n => n.id === from)!.name;
        nodes[id] = { ...nodes[id], status: 'degraded', word: `${nodes[id].word} · dependency affected`, impact: `Upstream ${fromName} failed a direct check; this node reports no failure of its own.`, hypothesis: `If ${fromName} recovers, this node may return to healthy; that is a hypothesis, not an established cause.` };
        const next = NODES.find(n => n.id === id);
        if (!next) break;
      }
    }
  }
  return nodes;
}

const COL_W = 132, ROW_H = 92, PAD = 4;

export function Pipeline({ data }: { data: Projection }) {
  const nodes = state(data);
  const [selected, setSelected] = useState('kafka');
  const width = NODES.length ? 2 * PAD + (8 + 1) * COL_W : 0;
  const height = 3 * ROW_H;
  const pos = (n: NodeSpec) => ({ x: PAD + n.column * COL_W + COL_W / 2, y: 26 + n.row * ROW_H });
  const failing = NODES.filter(n => nodes[n.id].status === 'failed').length;
  const affected = NODES.filter(n => nodes[n.id].impact !== 'No dependency impact observed' && nodes[n.id].status !== 'failed').length;
  const detail = nodes[selected];

  return (
    <div className="stack">
      <div className="metrics">
        <div className="metric"><div className="muted small">Direct failures</div><div className={`num ${failing ? 'failed' : 'healthy'}`}>{failing}</div><div className="muted small">Checks that failed right now</div></div>
        <div className="metric"><div className="muted small">Dependency-affected</div><div className={`num ${affected ? 'degraded' : ''}`}>{affected}</div><div className="muted small">Downstream of a failure, no own failure</div></div>
        <div className="metric"><div className="muted small">Not monitored</div><div className="num unknown">{NODES.filter(n => !nodes[n.id].monitored).length}</div><div className="muted small">No probe in this API</div></div>
      </div>

      <Panel title="Data architecture" aside={<span className="small muted">Select a component to inspect its evidence</span>}>
        <div className="graph">
          <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Pipeline architecture, selectable components">
            <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" className="arrowhead" /></marker></defs>
            {FLOW.map(([from, to]) => {
              const a = pos(NODES.find(n => n.id === from)!), b = pos(NODES.find(n => n.id === to)!);
              return <line key={from + to} className="edge flow" x1={a.x + 38} y1={a.y} x2={b.x - 40} y2={b.y} markerEnd="url(#arrow)" />;
            })}
            {CONTROL.map(([from, to]) => {
              const a = pos(NODES.find(n => n.id === from)!), b = pos(NODES.find(n => n.id === to)!);
              return <line key={from + to} className="edge control" x1={a.x} y1={a.y - 22} x2={b.x} y2={b.y + 30} markerEnd="url(#arrow)" />;
            })}
            {NODES.map(node => {
              const p = pos(node), st = nodes[node.id];
              const isSelected = selected === node.id;
              return <g key={node.id} role="button" tabIndex={0} aria-pressed={isSelected} aria-label={`${node.name}: ${st.word}`}
                className={`node ${st.status} ${isSelected ? 'selected' : ''}`}
                transform={`translate(${p.x - 44}, ${p.y - 22})`}
                onClick={() => setSelected(node.id)}
                onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(node.id); } }}>
                <rect width={88} height={44} rx={10} className="node-box" />
                <text x={44} y={18} textAnchor="middle" className="node-name">{node.name}</text>
                <text x={44} y={33} textAnchor="middle" className="node-status">{st.status === 'healthy' ? '●' : st.status === 'failed' ? '✕' : st.status === 'degraded' ? '▲' : '?'} {st.word.split(' · ')[0]}</text>
              </g>;
            })}
          </svg>
        </div>
        <div className="legend">
          <span className="healthy"><i className="dot" />Healthy</span>
          <span className="failed"><i className="dot" />Failed</span>
          <span className="degraded"><i className="dot" />Dependency affected or degraded</span>
          <span className="unknown"><i className="dot" />Unknown or not monitored</span>
          <span className="small muted">— solid: data flow · - - dashed: control dependency</span>
        </div>
      </Panel>

      <div className="split">
        <Panel title={NODES.find(n => n.id === selected)!.name}>
          <Kv label="Status"><StatusTag status={detail.status} word={detail.word} /></Kv>
          <Kv label="Observed at">{detail.observedAt ?? 'Not observed'}</Kv>
          <Kv label="Check">{detail.check}</Kv>
          {detail.metrics.map(([label, value]) => <Kv key={label} label={label}>{value}</Kv>)}
          <Kv label="Dependency impact">{detail.impact}</Kv>
        </Panel>
        <Panel title="Diagnostic summary">
          <p>{detail.hypothesis ?? 'No hypothesis is recorded: the evidence above does not establish a cause.'}</p>
          <p className="small muted">Hypotheses are labelled as such. No restart or repair action is offered here: this view is read-only.</p>
        </Panel>
      </div>
    </div>
  );
}
