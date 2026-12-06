import { useMemo, useState } from 'react';
import { loadSnapshot } from '../health';
import type { Component, HealthStatus, Snapshot } from '../health';
import { useObservation } from '../useObservation';
import { Kv, Panel, State } from '../components';

const WORDS: Record<HealthStatus, string> = { green: 'Healthy', amber: 'Degraded', red: 'Failed', grey: 'Unknown' };
const GLYPH: Record<HealthStatus, string> = { green: '●', amber: '▲', red: '✕', grey: '?' };

function HealthTag({ status, word }: { status: HealthStatus; word?: string }) {
  return <span className={`tag ${status}`}><span aria-hidden="true" className="tag-icon">{GLYPH[status]}</span>{word ?? WORDS[status]}</span>;
}

/** Longest-path layering over data edges only, so control edges never move a component's column. */
function layout(snapshot: Snapshot) {
  const rank = new Map<string, number>();
  const ids = snapshot.components.map(c => c.id);
  ids.forEach(id => rank.set(id, 0));
  const dataEdges = snapshot.edges.filter(e => e.kind === 'data');
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const edge of dataEdges) {
      const next = Math.min(ids.length, (rank.get(edge.from) ?? 0) + 1);
      if ((rank.get(edge.to) ?? 0) < next) { rank.set(edge.to, next); changed = true; }
    }
    if (!changed) break;
  }
  const columns = new Map<number, string[]>();
  for (const id of ids) {
    const column = rank.get(id) ?? 0;
    columns.set(column, [...(columns.get(column) ?? []), id]);
  }
  const positions = new Map<string, { x: number; y: number }>();
  for (const [column, members] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
    members.forEach((id, index) => positions.set(id, { x: 110 + column * 150, y: 52 + index * 74 }));
  }
  const rows = Math.max(...[...columns.values()].map(m => m.length), 1);
  return { positions, width: 110 + ([...columns.keys()].length - 1) * 150 + 120, height: 52 + (rows - 1) * 74 + 60 };
}

export function Pipeline() {
  const { result, retry } = useObservation('snapshot', loadSnapshot);
  const snapshot = result.status === 'ready' ? result.data : null;
  const [selected, setSelected] = useState<string | null>(null);

  const geometry = useMemo(() => (snapshot ? layout(snapshot) : null), [snapshot]);
  const detail: Component | undefined = snapshot?.components.find(c => c.id === selected) ?? snapshot?.components[0];

  return (
    <div className="stack">
      {result.status === 'loading' && <Panel title="Health snapshot"><State kind="loading">Loading the typed health snapshot…</State></Panel>}
      {result.status === 'error' && <Panel title="Health snapshot"><State kind="error">The health snapshot could not be read or failed validation. No component status is shown.</State><button className="action" onClick={retry}>Retry</button></Panel>}
      {snapshot && geometry && <>
        <div className="metrics">
          <div className="metric"><div className="muted small">Overall</div><div className={`num ${snapshot.overall.status === 'green' ? 'healthy' : snapshot.overall.status === 'red' ? 'failed' : snapshot.overall.status === 'amber' ? 'degraded' : 'unknown'}`}>{WORDS[snapshot.overall.status]}</div><div className="muted small">Worst direct status</div></div>
          <div className="metric"><div className="muted small">Healthy</div><div className="num healthy">{snapshot.overall.counts.green}</div><div className="muted small">Fresh passing checks</div></div>
          <div className="metric"><div className="muted small">Red / amber / grey</div><div className="num"><span className="failed">{snapshot.overall.counts.red}</span> <span className="degraded">{snapshot.overall.counts.amber}</span> <span className="unknown">{snapshot.overall.counts.grey}</span></div><div className="muted small">Failed · degraded · unknown</div></div>
        </div>

        <Panel title="Data architecture" aside={<span className="small muted">Select a component · snapshot {snapshot.generatedAt}</span>}>
          <p className="small muted">Grey means unknown or not monitored, never failure. Amber marks a component affected by a dependency or degraded data, not a crash.</p>
          <div className="graph">
            <svg viewBox={`0 0 ${geometry.width} ${geometry.height}`} role="group" aria-label="Pipeline architecture from the health snapshot">
              <defs>
                <marker id="data-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" className="arrow-data" /></marker>
                <marker id="control-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" className="arrow-control" /></marker>
              </defs>
              {snapshot.edges.map((edge, index) => {
                const a = geometry.positions.get(edge.from), b = geometry.positions.get(edge.to);
                if (!a || !b) return null;
                const sameColumn = Math.abs(a.x - b.x) < 1;
                const x1 = sameColumn ? a.x + 60 : a.x + 46, y1 = sameColumn ? a.y + 12 : a.y;
                const x2 = sameColumn ? b.x + 60 : b.x - 48, y2 = sameColumn ? b.y - 12 : b.y;
                return <line key={`${edge.from}-${edge.to}-${index}`} className={`edge ${edge.kind}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  markerEnd={edge.kind === 'data' ? 'url(#data-arrow)' : 'url(#control-arrow)'}>
                  <title>{`${edge.kind === 'data' ? 'Data flow' : 'Control dependency'}: ${edge.from} → ${edge.to}${edge.label ? ` (${edge.label})` : ''}`}</title>
                </line>;
              })}
              {snapshot.components.map(component => {
                const p = geometry.positions.get(component.id)!;
                const isSelected = detail?.id === component.id;
                const name = component.id.replace('source:', '');
                return <g key={component.id} role="button" tabIndex={0} aria-pressed={isSelected}
                  aria-label={`${name}: ${WORDS[component.status]}`}
                  className={`node ${component.status} ${isSelected ? 'selected' : ''}`}
                  transform={`translate(${p.x - 46}, ${p.y - 17})`}
                  onClick={() => setSelected(component.id)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(component.id); } }}>
                  <rect width={92} height={34} rx={9} className="node-box" />
                  <text x={46} y={14} textAnchor="middle" className="node-name">{name.length > 15 ? name.slice(0, 14) + '…' : name}<title>{component.id}</title></text>
                  <text x={46} y={27} textAnchor="middle" className="node-status">{GLYPH[component.status]} {WORDS[component.status]}</text>
                </g>;
              })}
            </svg>
          </div>
          <div className="legend">
            <span className="healthy"><i className="dot" />Healthy</span>
            <span className="degraded"><i className="dot" />Degraded or dependency-affected</span>
            <span className="failed"><i className="dot" />Failed check</span>
            <span className="unknown"><i className="dot" />Unknown or not monitored</span>
            <span className="small muted">— solid: data flow · - - dashed: control dependency</span>
          </div>
        </Panel>

        {detail && <div className="split">
          <Panel title={detail.id}>
            <Kv label="Status"><HealthTag status={detail.status} /></Kv>
            <Kv label="Basis">{`${detail.basis === 'probe' ? 'Probe executed for this snapshot' : 'Replayed from a recording'}`}</Kv>
            <Kv label="Check">{`${detail.check.result}${detail.check.reason ? ` · ${detail.check.reason}` : ''}`}</Kv>
            <Kv label="Observed at">{detail.observedAt ?? 'Not observed'}</Kv>
            <Kv label="Fresh until">{detail.freshnessDeadline ?? 'No deadline recorded'}</Kv>
            <Kv label="Evidence">{detail.evidenceRef ?? 'None recorded'}</Kv>
            {detail.metrics.map(([label, value]) => <Kv key={label} label={label.replaceAll('_', ' ')}>{value}</Kv>)}
          </Panel>
          <Panel title="Dependency impact">
            {detail.impact.reason ? <p>{detail.impact.reason}</p> : <p>No dependency impact is recorded for this component.</p>}
            {detail.impact.affected.length > 0 && <p className="small muted">Affected: {detail.impact.affected.join(', ')}</p>}
            <p className="small muted">{snapshot.limits.dependency_rule ?? 'An upstream failure never marks a downstream component red.'}</p>
            <p className="small muted">{snapshot.limits.no_delivery_guarantee === 'true' ? 'No end-to-end delivery guarantee is established.' : snapshot.limits.not_monitored ?? 'Hypotheses are not presented as causes; this view is read-only.'}</p>
            <p className="small muted">No restart or repair control is offered: the dashboard is read-only.</p>
          </Panel>
        </div>}
      </>}
    </div>
  );
}
