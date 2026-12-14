import { useMemo } from 'react';
import type { Projection } from '../projection';
import type { DataMode } from '../ingestState';
import type { Source } from '../sources';
import { loadWorkspaceState, selectHomeVariant, idleSteps, sourcesByTrouble } from '../workspace';
import { useObservation } from '../useObservation';
import { LastError, Panel, State, StatusTag } from '../components';
import { stateView } from '../sources';

const number = (value: number | null) => (value === null ? '—' : value.toLocaleString());

function Metric({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: string }) {
  return <div className="metric">
    <div className="muted small">{label}</div>
    <div className={`num ${tone ?? ''}`}>{value}</div>
    <div className="muted small">{detail}</div>
  </div>;
}

function SourceCard({ source, onOpen }: { source: Source; onOpen: (id: string) => void }) {
  const state = stateView(source);
  return <article className="home-source" data-source-id={source.id} data-state={source.state}>
    <div className="row" style={{ justifyContent: 'space-between' }}>
      <div className="src-name">{source.name}</div>
      <StatusTag status={state.tone} word={state.word} />
    </div>
    <div className="dense small">
      <div className="kv"><span className="muted">Records ingested</span><span className="num">{number(source.recordsIngested)}</span></div>
      <div className="kv"><span className="muted">Last event</span><span className="num-small">{source.lastEventAt ?? 'none reported'}</span></div>
      <div className="kv"><span className="muted">Health</span><span>{source.state === 'running' ? 'Adapter process reports running' : state.reason}</span></div>
    </div>
    {source.lastError && <p className="small"><LastError text={source.lastError} /></p>}
    <button className="link small" onClick={() => onOpen(source.id)}>Open source detail</button>
  </article>;
}

export function Home({ data, dataMode, onOpenSources, onOpenSource, onOpenReplay, onOpenPlayground }: {
  data: Projection;
  dataMode: DataMode | null;
  onOpenSources: () => void;
  onOpenSource: (id: string) => void;
  onOpenReplay: () => void;
  onOpenPlayground: () => void;
}) {
  const workspace = useObservation('workspace-home', loadWorkspaceState);
  const sources = workspace.result.status === 'ready' ? workspace.result.data.sourceList.sources : [];
  const ingest = workspace.result.status === 'ready' ? workspace.result.data.ingest : null;
  const processed = (data.eventCount ?? 0) > 0 || data.windows.length > 0;
  const variant = selectHomeVariant({ sources, dataMode, processed });

  const totalRecords = useMemo(() => sources.reduce((sum, source) => sum + (source.recordsIngested ?? 0), 0), [sources]);
  const running = sources.filter(source => source.state === 'running').length;
  const ordered = sourcesByTrouble(sources);
  const failed = ordered.filter(source => source.state === 'failed');
  const lag = ingest?.projection ?? null;
  const stalled = Object.values(ingest?.publish ?? {}).filter(batch => batch.stalled).length;

  if (workspace.result.status === 'loading') {
    return <Panel title="Workspace"><State kind="loading">Reading sources and pipeline state…</State></Panel>;
  }
  if (workspace.result.status === 'error') {
    return <Panel title="Workspace state unavailable">
      <State kind="error">The source list could not be read, so ingestion state is unknown, not idle.</State>
      <button className="action" onClick={workspace.retry}>Retry</button>
    </Panel>;
  }

  return <div className="stack home" data-variant={variant}>
    {variant === 'failure' && <Panel title="Something needs attention" aside={<StatusTag status="failed" word={`${failed.length} failed`} />}>
      <p className="small muted">The affected source is listed first with the error the control plane recorded for it. This is not a healthy state.</p>
      <div className="stack">
        {failed.map(source => <SourceCard key={source.id} source={source} onOpen={onOpenSource} />)}
      </div>
      <div className="row">
        <button className="action primary" onClick={onOpenSources}>Open Sources to fix this</button>
        <button className="link small" onClick={onOpenSources}>Review every source</button>
      </div>
    </Panel>}

    {variant === 'idle' && <Panel title={sources.length === 0 ? 'Collect your first records' : 'Nothing is being ingested yet'} aside={<StatusTag status="unknown" word="Idle" />}>
      <p>{sources.length === 0
        ? 'No source is configured, so no records are being collected. Nothing here is a measurement of a healthy pipeline.'
        : `${sources.length} source${sources.length === 1 ? ' is' : 's are'} configured, but none is running. No records are being collected right now.`}</p>
      <ol className="steps">
        {idleSteps(sources).map(step => <li key={step.key}><strong>{step.label}.</strong> <span className="muted">{step.detail}</span></li>)}
      </ol>
      <div className="row">
        <button className="action primary" onClick={onOpenSources}>{sources.length === 0 ? 'Add a source' : 'Open Sources'}</button>
      </div>
      <p className="small muted">Want to understand the pipeline before you operate it? Both of these work with no source configured.</p>
      <div className="row">
        <button className="button" onClick={onOpenPlayground}>Open the playground</button>
        <button className="button" onClick={onOpenReplay}>Open the recorded replay</button>
      </div>
      {processed && <p className="small muted">Some records from an earlier run are already stored ({number(data.eventCount)} retained). That is stored data, not current collection.</p>}
    </Panel>}

    {variant === 'active' && <>
      <div className="metrics">
        <Metric label="Sources running" value={`${running} of ${sources.length}`} detail={running > 0 ? 'Adapter processes the control plane reports running' : 'No adapter is running; showing stored records'} tone={running > 0 ? 'healthy' : 'unknown'} />
        <Metric label="Records ingested" value={number(totalRecords)} detail="Sum reported per configured source" />
        <Metric label="Records processed" value={number(data.eventCount)} detail={data.eventCount === null ? 'Not reported by the API' : 'Rows retained in the Silver table'} />
      </div>
      <div className="metrics">
        <Metric label="Event-time windows" value={number(data.windows.length)} detail="Recorded minutes with counts" />
        <Metric label="Quarantined" value={number(data.quarantineCount)} detail={data.quarantineCount === null ? 'Not reported by the API' : 'Records rejected before Silver'} tone={(data.quarantineCount ?? 0) > 0 ? 'degraded' : undefined} />
        <Metric label="Data mode" value={(dataMode ?? 'unknown').toUpperCase()} detail="Reported by /ingest/state" />
      </div>

      <Panel title="Sources" aside={<button className="link small" onClick={onOpenSources}>Manage sources</button>}>
        {ordered.length === 0
          ? <State kind="empty">Records are stored but no source is configured. That is stored data, not current collection.</State>
          : <div className="home-sources">{ordered.map(source => <SourceCard key={source.id} source={source} onOpen={onOpenSource} />)}</div>}
      </Panel>

      <Panel title="Pipeline summary">
        <div className="dense small">
          <div className="kv"><span className="muted">Consumer projection lag</span><span>{lag === null ? 'Not measured' : lag.messages === null ? (lag.reason ?? 'Not measured') : `${lag.messages.toLocaleString()} messages awaiting projection`}</span></div>
          <div className="kv"><span className="muted">Stalled publish batches</span><span>{ingest === null ? 'Not measured' : stalled > 0 ? `${stalled} stalled` : 'None reported'}</span></div>
          <div className="kv"><span className="muted">Overall probe status</span><span><StatusTag status={data.overall === 'ok' ? 'healthy' : 'degraded'} word={data.overall} /></span></div>
        </div>
        <p className="small muted">Each value comes from the endpoint named beside it. “Not measured” means the API did not return it, not that it is zero.</p>
      </Panel>
    </>}
  </div>;
}
