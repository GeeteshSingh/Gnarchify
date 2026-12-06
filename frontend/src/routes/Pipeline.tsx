import { useMemo, useState } from 'react';
import { loadSnapshot } from '../health';
import type { Component, HealthStatus, Snapshot } from '../health';
import { useObservation } from '../useObservation';
import { Kv, Panel, State } from '../components';
import { sourceName } from '../observations';

const WORDS: Record<HealthStatus, string> = { green: 'Healthy', amber: 'Degraded', red: 'Failed', grey: 'Unknown' };
const GLYPH: Record<HealthStatus, string> = { green: '●', amber: '▲', red: '✕', grey: '?' };

const NODE_W = 164;
const NODE_H = 58;
const COL_GAP = 204;
const ROW_GAP = 94;
const PAD = 26;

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
    members.forEach((id, index) => positions.set(id, {
      x: PAD + NODE_W / 2 + column * COL_GAP,
      y: PAD + NODE_H / 2 + index * ROW_GAP,
    }));
  }
  const rows = Math.max(...[...columns.values()].map(m => m.length), 1);
  return {
    positions,
    width: PAD * 2 + NODE_W + ([...columns.keys()].length - 1) * COL_GAP,
    height: PAD * 2 + NODE_H + (rows - 1) * ROW_GAP,
  };
}

function displayName(component: Component): string {
  return component.id.startsWith('source:') ? sourceName(component.id.slice('source:'.length)) : component.id;
}

function wrapLabel(name: string, maxChars = 24, maxLines = 2): string[] {
  const words = name.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) { lines.push(line); line = word; }
    else line = candidate;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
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
                const dx = b.x - a.x, dy = b.y - a.y;
                let x1: number, y1: number, x2: number, y2: number;
                if (Math.abs(dx) >= Math.abs(dy)) {
                  const dir = dx >= 0 ? 1 : -1;
                  x1 = a.x + dir * (NODE_W / 2); y1 = a.y; x2 = b.x - dir * (NODE_W / 2); y2 = b.y;
                } else {
                  const dir = dy >= 0 ? 1 : -1;
                  x1 = a.x; y1 = a.y + dir * (NODE_H / 2); x2 = b.x; y2 = b.y - dir * (NODE_H / 2);
                }
                return <line key={`${edge.from}-${edge.to}-${index}`} className={`edge ${edge.kind}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  markerEnd={edge.kind === 'data' ? 'url(#data-arrow)' : 'url(#control-arrow)'}>
                  <title>{`${edge.kind === 'data' ? 'Data flow' : 'Control dependency'}: ${edge.from} → ${edge.to}${edge.label ? ` (${edge.label})` : ''}`}</title>
                </line>;
              })}
              {snapshot.components.map(component => {
                const p = geometry.positions.get(component.id)!;
                const isSelected = detail?.id === component.id;
                const name = displayName(component);
                const lines = wrapLabel(name);
                const statusY = lines.length > 1 ? 49 : 45;
                return <g key={component.id} role="button" tabIndex={0} aria-pressed={isSelected}
                  aria-label={`${name}: ${WORDS[component.status]}`}
                  className={`node ${component.status} ${isSelected ? 'selected' : ''}`}
                  transform={`translate(${p.x - NODE_W / 2}, ${p.y - NODE_H / 2})`}
                  onClick={() => setSelected(component.id)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelected(component.id); } }}>
                  {isSelected && <rect className="node-selection" x={-4} y={-4} width={NODE_W + 8} height={NODE_H + 8} rx={15} aria-hidden="true" />}
                  <rect width={NODE_W} height={NODE_H} rx={13} className="node-box" />
                  {lines.map((line, i) => <text key={i} x={NODE_W / 2} y={lines.length > 1 ? 20 + i * 15 : 26} textAnchor="middle" className="node-name">{line}</text>)}
                  <title>{component.id}</title>
                  <text x={NODE_W / 2} y={statusY} textAnchor="middle" className="node-status">{GLYPH[component.status]} {WORDS[component.status]}</text>
                </g>;
              })}
            </svg>
          </div>
          <div className="legend">
            <span className="healthy"><i className="dot" />Healthy</span>
            <span className="degraded"><i className="dot" />Degraded or dependency-affected</span>
            <span className="failed"><i className="dot" />Failed check</span>
            <span className="unknown"><i className="dot" />Unknown or not monitored</span>
            <span className="small muted"><i className="legend-line data" />solid: data flow · <i className="legend-line control" />dashed: control dependency</span>
          </div>
        </Panel>

        {detail && <div className="split">
          <Panel title={detail.id}>
            <div className="dense">
              <Kv label="Status"><HealthTag status={detail.status} /></Kv>
              <Kv label="Kind">{detail.kind}</Kv>
              <Kv label="Basis">{`${detail.basis === 'probe' ? 'Probe executed for this snapshot' : 'Replayed from a recording'}`}</Kv>
              <Kv label="Check">{`${detail.check.result}${detail.check.reason ? ` · ${detail.check.reason}` : ''}`}</Kv>
              <Kv label="Observed at">{detail.observedAt ?? 'Not observed'}</Kv>
              <Kv label="Fresh until">{detail.freshnessDeadline ?? 'No deadline recorded'}</Kv>
              <Kv label="Evidence">{detail.evidenceRef ?? 'None recorded'}</Kv>
              {detail.metrics.map(([label, value]) => <Kv key={label} label={label.replaceAll('_', ' ')}>{value}</Kv>)}
            </div>
          </Panel>
          <Panel title="Dependency impact">
            <div className="dense">
              {detail.impact.reason ? <p>{detail.impact.reason}</p> : <p>No dependency impact is recorded for this component.</p>}
              {detail.impact.affected.length > 0 && <p className="small muted">Affected: {detail.impact.affected.join(', ')}</p>}
              <p className="small muted">{snapshot.limits.dependency_rule ?? 'An upstream failure never marks a downstream component red.'}</p>
              <p className="small muted">{snapshot.limits.no_delivery_guarantee === 'true' ? 'No end-to-end delivery guarantee is established.' : snapshot.limits.not_monitored ?? 'Hypotheses are not presented as causes; this view is read-only.'}</p>
              <p className="small muted">No restart or repair control is offered: the dashboard is read-only.</p>
            </div>
          </Panel>
        </div>}
      </>}
    </div>
  );
}
