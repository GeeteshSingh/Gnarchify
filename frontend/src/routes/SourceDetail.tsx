import { useMemo } from 'react';
import type { SourceId } from '../observations';
import { loadClassification, reasonLabel, sourceName } from '../observations';
import { loadWorkspaceState, loadSourceWindows } from '../workspace';
import { useObservation } from '../useObservation';
import { Bar, ChartTable, ColumnChart, Kv, LastError, Panel, State, StatusTag } from '../components';
import { stateView, formatCount, formatTime, ADAPTERS } from '../sources';
import { OverridePanel } from '../OverridePanel';

const adapterLabel = (kind: string) => ADAPTERS.find(a => a.kind === kind)?.label ?? kind;

export function SourceDetail({ sourceId, onBack, onOpenExplorer }: { sourceId: string; onBack: () => void; onOpenExplorer: (source: string) => void }) {
  const workspace = useObservation('source-detail', loadWorkspaceState);
  const source = workspace.result.status === 'ready'
    ? workspace.result.data.sourceList.sources.find(item => item.id === sourceId) ?? null
    : null;
  const adapter = (source?.adapter ?? null) as SourceId | null;
  const classification = useObservation(`detail-class:${adapter ?? 'none'}`, signal => loadClassification(adapter as SourceId, signal), adapter !== null);
  const windows = useObservation(`detail-windows:${adapter ?? 'none'}`, signal => loadSourceWindows(adapter as string, signal), adapter !== null);

  const bars: Bar[] = useMemo(() => {
    if (windows.result.status !== 'ready') return [];
    return windows.result.data.slice(0, 60).reverse().map(w => ({ label: w.minute.slice(11, 16), value: w.count }));
  }, [windows.result]);

  if (workspace.result.status === 'loading') return <Panel title="Source detail"><State kind="loading">Reading the source…</State></Panel>;
  if (workspace.result.status === 'error') return <Panel title="Source detail"><State kind="error">The source list could not be read, so this source is unknown.</State><button className="action" onClick={workspace.retry}>Retry</button></Panel>;
  if (!source) return <Panel title="Source detail">
    <State kind="empty">No configured source has the id {sourceId}. It may have been removed.</State>
    <button className="action" onClick={onBack}>Back to Sources</button>
  </Panel>;

  const state = stateView(source);

  return <div className="stack" data-source-detail={source.id}>
    <Panel title="Source detail" aside={<button className="link small" onClick={onBack}>Back to Sources</button>}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <div className="src-name">{source.name}</div>
          <div className="small muted">{adapterLabel(source.adapter)} · <span className="num">{source.id}</span></div>
        </div>
        <StatusTag status={state.tone} word={state.word} />
      </div>
      <div className="metrics">
        <div className="metric"><div className="muted small">Records ingested</div><div className="num" data-testid="detail-records">{formatCount(source.recordsIngested)}</div><div className="muted small">Reported by the adapter process</div></div>
        <div className="metric"><div className="muted small">Last event</div><div className="num small-num" data-testid="detail-last-event">{formatTime(source.lastEventAt)}</div><div className="muted small">Event time of the newest record</div></div>
        <div className="metric"><div className="muted small">Lifecycle</div><div className="num small-num" data-testid="detail-lifecycle">{state.word}</div><div className="muted small">Configured source state</div></div>
      </div>
      <div className="dense">
        <Kv label="Lifecycle reason">{state.reason}</Kv>
        <Kv label="Last error">{source.lastError ? <LastError text={source.lastError} /> : 'None recorded'}</Kv>
        <Kv label="Transport">{source.adapter === 'wikimedia.recentchange' ? 'Server-sent events (SSE)' : source.adapter === 'usgs.earthquake.summary' ? 'HTTP polling (USGS GeoJSON)' : 'File upload (CSV spool)'}</Kv>
        <Kv label="Endpoint">{typeof source.config.endpoint === 'string' ? source.config.endpoint : 'default endpoint'}</Kv>
      </div>
      <div className="row">
        <button className="action" onClick={() => onOpenExplorer(source.adapter)}>Open in Data Explorer filtered to this source</button>
      </div>
    </Panel>

    <Panel title="Workload classification" aside={<StatusTag status="unknown" word="Instantaneous sample" />}>
      {adapter === null || classification.result.status === 'loading' ? <State kind="loading">Loading classification…</State> : null}
      {classification.result.status === 'error' && <><State kind="error">Classification unavailable for this source.</State><button className="action" onClick={classification.retry}>Retry</button></>}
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
        <p className="small muted">One instantaneous sample with no history. It is not a source-health signal and does not control connections.</p>
      </>}
    </Panel>

    <Panel title="Recent recorded windows" aside={<span className="small muted">Source: GET /api/metrics/windows</span>}>
      {windows.result.status === 'loading' && <State kind="loading">Loading recorded windows…</State>}
      {windows.result.status === 'error' && <><State kind="error">Window counts unavailable for this source.</State><button className="action" onClick={windows.retry}>Retry</button></>}
      {windows.result.status === 'ready' && (bars.length === 0
        ? <State kind="empty">No recorded windows for this source. That is a measured zero, not a missing value.</State>
        : <><ColumnChart bars={bars} unit="recorded minutes" axisTitle="Event minute (UTC) · event-time counts" /><ChartTable caption="Recorded counts per event-time minute" bars={bars} /></>)}
      <p className="small muted">Each bar counts events by the minute of their own event time. This is not an ingest-arrival measurement.</p>
    </Panel>

    <OverridePanel source={adapter as SourceId} />

    <p className="small muted">Source: {sourceName(adapter as SourceId)}. Sources management (add, start, pause, remove) stays on the <button className="link" onClick={onBack}>Sources</button> screen.</p>
  </div>;
}
