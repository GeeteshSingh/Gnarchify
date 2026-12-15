import { useMemo, useState } from 'react';
import { kindLabel, loadSnapshot } from '../health';
import type { Component, HealthStatus, Snapshot } from '../health';
import { edgeEndpoints } from '../chart.ts';
import { useObservation } from '../useObservation';
import { useOperations } from '../useOperations';
import { abandonBatch, reconnectSource, TONE_GLYPH, TONE_WORD } from '../operations';
import type { ComponentOperation, Operations, SourceOperation, Tone } from '../operations';
import { Kv, LastError, Panel, State } from '../components';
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

const ID_LABELS: Record<string, string> = { schema_registry: 'Schema registry', api: 'API' };

function componentLabel(component: Component): string {
  if (component.id.startsWith('source:')) return sourceName(component.id.slice('source:'.length));
  return ID_LABELS[component.id] ?? component.id.replaceAll('_', ' ');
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

function OpsTag({ tone, word }: { tone: Tone; word: string }) {
  return <span className={`tag ${tone}`}><span aria-hidden="true" className="tag-icon">{TONE_GLYPH[tone]}</span>{word}</span>;
}

function when(value: string | null): string {
  return value ? value.replace('T', ' ').replace(/\.\d+Z$/, 'Z') : 'Not measured';
}

const OPERATION_LEGEND: { tone: Tone; description: string }[] = [
  { tone: 'degraded', description: 'Up but not fully working (connecting, or a reachable broker with its topic missing)' },
  { tone: 'failed', description: 'The server recorded a failed check or adapter cycle' },
  { tone: 'inactive', description: 'Stopped on purpose: inactive or paused, resumable' },
  { tone: 'unknown', description: 'The server has no measurement for this component' },
];

function ToneLegend() {
  return (
    <ul className="ops-legend" aria-label="Operation state legend">
      {OPERATION_LEGEND.map(item => <li key={item.tone}>
        <span className={`tag ${item.tone}`}><span aria-hidden="true" className="tag-icon">{TONE_GLYPH[item.tone]}</span>{TONE_WORD[item.tone]}</span>
        <span className="small muted">{item.description}</span>
      </li>)}
    </ul>
  );
}

function ReadinessTable({ components }: { components: ComponentOperation[] }) {
  return (
    <div className="table-scroll" role="group" aria-label="Infrastructure readiness" tabIndex={0}>
      <table className="data-table">
        <caption className="visually-hidden">Infrastructure readiness from the control plane</caption>
        <thead><tr><th scope="col">Component</th><th scope="col">State</th><th scope="col">Reason</th><th scope="col">Checked / measured</th></tr></thead>
        <tbody>
          {components.map(component => <tr key={component.id}>
            <th scope="row">{component.label}</th>
            <td><OpsTag tone={component.tone} word={component.word} /></td>
            <td className="small">{component.reason ?? 'No reason reported'}</td>
            <td className="small num">{when(component.checkedAt)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  );
}

function SourceTable({ sources, acting, onReconnect, onOpenSource }: {
  sources: SourceOperation[];
  acting: string | null;
  onReconnect: (id: string) => void;
  onOpenSource: (kind: string) => void;
}) {
  if (sources.length === 0) return <State kind="empty">No source is configured. Add one in the Source Inspector; nothing is invented here.</State>;
  return (
    <div className="table-scroll" role="group" aria-label="Configured sources" tabIndex={0}>
      <table className="data-table ops-sources">
        <caption className="visually-hidden">Configured sources and their server-reported lifecycle</caption>
        <thead><tr>
          <th scope="col">Source</th><th scope="col">Lifecycle</th><th scope="col">Records</th>
          <th scope="col">Last event</th><th scope="col">Lag</th><th scope="col">Last error</th><th scope="col">Actions</th>
        </tr></thead>
        <tbody>
          {sources.map(source => <tr key={source.id}>
            <th scope="row">
              <div className="src-name small">{source.label}</div>
              <div className="hash small muted">{source.id}</div>
            </th>
            <td><OpsTag tone={source.tone} word={source.word} /></td>
            <td className="num">{source.records.toLocaleString()}</td>
            <td className="small num">{source.lastEventAt ?? 'None recorded'}</td>
            <td className="small">{source.lagMeasured && source.lagSeconds !== null ? `${source.lagSeconds} s` : <span className="muted">Not measured</span>}</td>
            <td className="small">{source.lastError ? <LastError text={source.lastError} /> : <span className="muted">None recorded</span>}</td>
            <td>
              <div className="ops-actions">
                <button className="action small-action" disabled={acting !== null} title={acting !== null ? 'Another reconnect is still running; wait for it to finish' : undefined} aria-label={acting !== null ? `Reconnect ${source.label} (another reconnect is running)` : undefined} onClick={() => onReconnect(source.id)}>
                  {acting === source.id ? 'Reconnecting…' : 'Reconnect'}
                </button>
                <button className="link small" onClick={() => onOpenSource(source.kind)}>Open in Sources</button>
              </div>
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>
  );
}

function OperationsWorkspace({ onOpenSource }: { onOpenSource: (kind: string) => void }) {
  const { result, updatedAt, paused, retry } = useOperations();
  const [acting, setActing] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const operations: Operations | null = result.status === 'ready' ? result.data : null;

  async function reconnect(id: string) {
    setActing(id);
    setActionError(null);
    try { await reconnectSource(id); retry(); }
    catch (error) { setActionError(error instanceof Error ? error.message : 'Reconnect failed'); }
    finally { setActing(null); }
  }

  const status = paused ? 'Polling paused (tab hidden)' : updatedAt ? `Polled · last updated ${new Date(updatedAt).toISOString()}` : 'Polling every 3 s';

  return <>
    <Panel title="Pipeline operations" aside={<span className="small muted" role="status">{status}</span>}>
      {result.status === 'loading' && <State kind="loading">Reading the control plane…</State>}
      {result.status === 'error' && <><State kind="error">The control plane did not answer, so no operational state is shown. Nothing is guessed.</State><button className="action" onClick={retry}>Retry now</button></>}
      {operations && <>
        <div className="metrics">
          <div className="metric"><div className="muted small">Data mode</div><div className="num small-num">{operations.dataMode}</div><div className="muted small">{operations.modeSource === 'explicit' ? 'Set explicitly' : 'Derived from sources'}</div></div>
          <div className="metric"><div className="muted small">Sources</div><div className="num small-num">{operations.sources.length}</div><div className="muted small">{operations.counts.healthy} running · {operations.counts.failed} failed</div></div>
          <div className="metric"><div className="muted small">Degraded / inactive / unknown</div><div className="num small-num"><span className="degraded">{operations.counts.degraded}</span> <span className="inactive">{operations.counts.inactive}</span> <span className="unknown">{operations.counts.unknown}</span></div><div className="muted small">Distinct states, not colours alone</div></div>
          <div className="metric" data-testid="projection-lag"><div className="muted small">Ingested, awaiting projection</div><div className="num small-num">{operations.projection.measured && operations.projection.messages !== null ? operations.projection.messages.toLocaleString() : '—'}</div><div className="muted small">{operations.projection.measured ? `consumer-group lag · measured ${when(operations.projection.observedAt)}` : operations.projection.reason ?? 'not measured'}</div></div>
        </div>
        <p className="small muted">Snapshot generated by the server at <span className="num">{when(operations.generatedAt)}</span>. Polls run every 3 s and pause while this tab is hidden.</p>
        {operations.batches.filter(batch => !batch.sourceId && (batch.stage === 'publishing' || batch.stage === 'failed')).map(batch => (
          <p key={batch.digest} className="state-note error" role="alert" data-testid="pipeline-legacy-batch">
            Unclaimed publish batch <span className="num">{batch.digest.slice(0, 12)}</span>: {batch.stalled ? 'stalled' : batch.stage} {batch.stuckSeconds !== null ? `${batch.stuckSeconds} s` : 'for an unknown time'} ({batch.acknowledged} of {batch.total} acknowledged); no source owns it. {batch.reason ?? ''}
            <button className="action small" onClick={async () => { try { await abandonBatch(batch.digest); retry(); } catch { /* the next poll reflects the real state */ } }}>Abandon batch</button>
          </p>
        ))}
        {operations.sources.filter(source => source.publish && (source.publish.stage === 'publishing' || source.publish.stage === 'failed')).map(source => {
          const batch = source.publish!;
          return <p key={source.id} className="state-note error" role="alert" data-testid="pipeline-publish">
            {batch.stalled ? 'Stalled publish' : batch.stage === 'failed' ? 'Failed publish' : 'Publishing'} for {source.label}: batch <span className="num">{batch.digest.slice(0, 12)}</span>, started <span className="num">{when(batch.startedAt)}</span>, stuck {batch.stuckSeconds ?? 'an unknown time'} s (acknowledged {batch.acknowledged} of {batch.total}). {batch.reason ?? 'Within the publish budget.'} Clear it with Retry publish or Abandon publish in the Source Inspector.
          </p>;
        })}
        <ToneLegend />
        {actionError && <p className="state-note error" role="alert">Action failed: {actionError}</p>}
        <h3>Infrastructure readiness</h3>
        <ReadinessTable components={operations.components} />
        <h3>Sources</h3>
        <SourceTable sources={operations.sources} acting={acting} onReconnect={reconnect} onOpenSource={onOpenSource} />
        <p className="small muted">Reconnect performs the control plane&apos;s disconnect → start cycle only. Broker, registry, topic and offset reset are not offered because the API exposes no such action; nothing destructive is hidden behind a button.</p>
      </>}
    </Panel>

    {operations && operations.diagnostics.length > 0 && <Panel title="Failure diagnostics" aside={<span className="small muted">From server-reported state</span>}>
      <div className="table-scroll" role="group" aria-label="Failure diagnostics" tabIndex={0}>
        <table className="data-table">
          <caption className="visually-hidden">Components and sources reporting a problem</caption>
          <thead><tr><th scope="col">Component</th><th scope="col">State</th><th scope="col">Reason</th><th scope="col">Last error</th></tr></thead>
          <tbody>
            {operations.diagnostics.map((item, index) => <tr key={`${item.component}-${index}`}>
              <th scope="row">{item.component}</th>
              <td><OpsTag tone={item.tone} word={TONE_WORD[item.tone]} /></td>
              <td className="small">{item.reason}</td>
              <td className="small">{item.error ? <LastError text={item.error} /> : <span className="muted">No error text recorded</span>}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </Panel>}
  </>;
}

export function Pipeline({ onOpenSource }: { onOpenSource: (kind: string) => void }) {
  const { result, retry } = useObservation('snapshot', loadSnapshot);
  const snapshot = result.status === 'ready' ? result.data : null;
  const [selected, setSelected] = useState<string | null>(null);

  const geometry = useMemo(() => (snapshot ? layout(snapshot) : null), [snapshot]);
  const detail: Component | undefined = snapshot?.components.find(c => c.id === selected) ?? snapshot?.components[0];

  return (
    <div className="stack">
      <div className="related-links small">
        <span className="muted">Related evidence:</span>
        <a className="link" href="#consumers">Consumer &amp; recovery</a>
        <a className="link" href="#quality">Data quality</a>
      </div>
      <OperationsWorkspace onOpenSource={onOpenSource} />

      <h2 className="section-heading">Architecture and typed health</h2>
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
                const { x1, y1, x2, y2 } = edgeEndpoints(a, b, NODE_W, NODE_H);
                return <line key={`${edge.from}-${edge.to}-${index}`} className={`edge ${edge.kind}`} x1={x1} y1={y1} x2={x2} y2={y2}
                  markerEnd={edge.kind === 'data' ? 'url(#data-arrow)' : 'url(#control-arrow)'}>
                  <title>{`${edge.kind === 'data' ? 'Data flow' : 'Control dependency'}: ${edge.from} → ${edge.to}${edge.label ? ` (${edge.label})` : ''}`}</title>
                </line>;
              })}
              {snapshot.components.map(component => {
                const p = geometry.positions.get(component.id)!;
                const isSelected = detail?.id === component.id;
                const name = componentLabel(component);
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
          <Panel title={componentLabel(detail)} aside={<span className="small muted hash">{detail.id}</span>}>
            <div className="dense">
              <Kv label="Status"><HealthTag status={detail.status} /></Kv>
              <Kv label="Kind">{kindLabel(detail.kind)} <span className="muted small">({detail.kind})</span></Kv>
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
