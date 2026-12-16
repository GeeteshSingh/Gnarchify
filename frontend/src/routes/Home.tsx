import { useMemo } from 'react';
import type { Projection } from '../projection';
import type { DataMode } from '../ingestState';
import type { Source } from '../sources';
import { loadWorkspaceState, selectHomeVariant, idleSteps, sourcesByTrouble } from '../workspace';
import { useObservation } from '../useObservation';
import { loadSnapshot } from '../health';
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

type Attention = { key: string; tone: 'failed' | 'degraded' | 'unknown'; title: string; reason: string };

export function Home({ data, dataMode, onOpenSources, onOpenSource, onOpenReplay, onOpenPlayground, onOpenOverview, onOpenPipeline, onOpenExplore, onOpenQuality, onOpenQuarantine }: {
  data: Projection;
  dataMode: DataMode | null;
  onOpenSources: () => void;
  onOpenSource: (id: string) => void;
  onOpenReplay: () => void;
  onOpenPlayground: () => void;
  onOpenOverview: () => void;
  onOpenPipeline: () => void;
  onOpenExplore: () => void;
  onOpenQuality: () => void;
  onOpenQuarantine: () => void;
}) {
  const workspace = useObservation('workspace-home', loadWorkspaceState);
  const snapshot = useObservation('snapshot', loadSnapshot);
  const snapshotData = snapshot.result.status === 'ready' ? snapshot.result.data : null;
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

  const lastWindow = data.windows.length > 0
    ? data.windows.reduce((latest, w) => (Date.parse(w.minute) > Date.parse(latest.minute) ? w : latest), data.windows[0])
    : null;

  const attention = useMemo<Attention[]>(() => {
    const items: Attention[] = failed.map(source => ({
      key: `source:${source.id}`,
      tone: 'failed',
      title: `${source.name} failed`,
      reason: source.lastError ?? stateView(source).reason,
    }));
    for (const component of snapshotData?.components ?? []) {
      if (component.basis !== 'probe' || (component.status !== 'amber' && component.status !== 'red')) continue;
      items.push({
        key: `component:${component.id}`,
        tone: component.status === 'red' ? 'failed' : 'degraded',
        title: `${component.id.replaceAll('_', ' ')} ${component.status === 'red' ? 'failed' : 'degraded'}`,
        reason: component.check.reason ?? component.impact.reason ?? 'No reason recorded by the probe.',
      });
    }
    if (stalled > 0) items.push({ key: 'stalled', tone: 'degraded', title: `${stalled} stalled publish ${stalled === 1 ? 'batch' : 'batches'}`, reason: 'A publish batch has stopped advancing.' });
    if (lag && lag.messages !== null && lag.messages > 0) items.push({ key: 'lag', tone: 'degraded', title: `${lag.messages.toLocaleString()} messages awaiting projection`, reason: 'The consumer is behind the stored projection.' });
    return items.slice(0, 4);
  }, [failed, snapshotData, stalled, lag]);

  const action = useMemo<{ label: string; reason: string; onClick: () => void }>(() => {
    if (variant === 'failure') {
      return { label: 'Open Sources to fix this', reason: `${failed.length} source${failed.length === 1 ? ' has' : 's have'} failed; the control plane recorded the reason above.`, onClick: onOpenSources };
    }
    if (variant === 'idle') {
      return sources.length === 0
        ? { label: 'Add a source', reason: 'No source is configured, so nothing is being collected yet.', onClick: onOpenSources }
        : { label: 'Open Sources', reason: `${sources.length} source${sources.length === 1 ? ' is' : 's are'} configured but none is collecting.`, onClick: onOpenSources };
    }
    if (attention.length > 0) {
      return { label: 'Review Data Journey', reason: 'A component is degraded or a component probe reports a reason worth checking.', onClick: onOpenPipeline };
    }
    return { label: 'Explore Data', reason: 'Records are flowing; inspect the stored rows and filters.', onClick: onOpenExplore };
  }, [variant, failed.length, sources.length, attention.length, onOpenSources, onOpenPipeline, onOpenExplore]);

  const condition = useMemo<{ tone: 'healthy' | 'failed' | 'degraded' | 'unknown'; word: string; reason: string }>(() => {
    if (variant === 'failure') {
      return { tone: 'failed', word: 'Degraded', reason: `${failed.length} source${failed.length === 1 ? ' has' : 's have'} failed; the recorded reason is in the list below.` };
    }
    if (variant === 'idle') {
      return sources.length === 0
        ? { tone: 'unknown', word: 'Not collecting', reason: 'No source is configured, so nothing is being collected.' }
        : { tone: 'unknown', word: 'Not collecting', reason: `${sources.length} source${sources.length === 1 ? ' is' : 's are'} configured but none is collecting.` };
    }
    if (attention.length > 0) {
      return { tone: 'degraded', word: 'Degraded', reason: `${attention.length} item${attention.length === 1 ? '' : 's'} need attention, starting with ${attention[0].title}.` };
    }
    return { tone: 'healthy', word: 'Healthy', reason: `${running} of ${sources.length} sources running; no failure or degraded component is reported right now.` };
  }, [variant, failed.length, sources.length, attention, running]);

  if (workspace.result.status === 'loading') {
    return <div className="loading-region"><Panel title="Overview"><State kind="loading">Reading sources and pipeline state…</State></Panel></div>;
  }
  if (workspace.result.status === 'error') {
    return <div className="loading-region"><Panel title="Workspace state unavailable">
      <State kind="error">The source list could not be read, so ingestion state is unknown, not idle.</State>
      <button className="action" onClick={workspace.retry}>Retry</button>
    </Panel></div>;
  }

  return <div className="stack home" data-variant={variant}>
    <div className="priority-grid">
      <section className="priority-card" data-priority="now" aria-labelledby="priority-now">
        <p className="eyebrow" id="priority-now">Now</p>
        <div className="priority-figures">
          <div className="priority-figure">
            <span className="num priority-num" data-testid="overview-last-interval">{lastWindow ? number(lastWindow.count) : 'Not measured'}</span>
            <span className="small muted">{lastWindow ? `records in the last recorded minute · ${lastWindow.minute.slice(11, 16)} UTC` : 'no recorded minute window yet'}</span>
          </div>
          <div className="priority-figure">
            <span className="num priority-num" data-testid="overview-active-sources">{`${running} of ${sources.length}`}</span>
            <span className="small muted">sources actively running</span>
          </div>
        </div>
      </section>

      <section className="priority-card" data-priority="attention" aria-labelledby="priority-attention">
        <p className="eyebrow" id="priority-attention">System condition</p>
        <p className="system-condition" data-testid="overview-condition">
          <StatusTag status={condition.tone} word={condition.word} />
          <span className="small muted">{condition.reason}</span>
        </p>
        {attention.length === 0
          ? <div className="attention-empty" data-testid="attention-none">
              <p className="small muted">{variant === 'idle' ? 'No source is configured, so there is nothing to watch yet.' : 'That is not a guarantee of health.'}</p>
            </div>
          : <ul className="attention-list" aria-label="Needs attention">
            {attention.map(item => <li key={item.key} data-tone={item.tone}>
              <StatusTag status={item.tone === 'failed' ? 'failed' : 'degraded'} word={item.title} />
              <span className="small muted">{item.reason}</span>
            </li>)}
          </ul>}
      </section>

      <section className="priority-card" data-priority="action" aria-labelledby="priority-action">
        <p className="eyebrow" id="priority-action">Next action</p>
        <p className="small muted">{action.reason}</p>
        <button className="action primary" data-testid="overview-primary" onClick={action.onClick}>{action.label}</button>
      </section>
    </div>

    {variant === 'idle' && <>
      <Panel title={sources.length === 0 ? 'Collect your first records' : 'Nothing is being ingested yet'} aside={<StatusTag status="unknown" word="Idle" />}>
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
          <button className="button" onClick={onOpenReplay}>Open the recorded run</button>
        </div>
        {processed && <p className="small muted">Some records from an earlier run are already stored ({number(data.eventCount)} retained). That is stored data, not current collection.</p>}
      </Panel>
    </>}

    {variant !== 'idle' && <>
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
    </>}

    <Panel title="Sources" aside={<button className="link small" onClick={onOpenSources}>Manage sources</button>}>
      {ordered.length === 0
        ? <State kind="empty">Records are stored but no source is configured. That is stored data, not current collection.</State>
        : <div className="home-sources">{ordered.map(source => <SourceCard key={source.id} source={source} onOpen={onOpenSource} />)}</div>}
    </Panel>

    <Panel title="Pipeline summary" aside={<button className="link small" onClick={onOpenPipeline}>Open Data Journey</button>}>
      <div className="dense small">
        <div className="kv"><span className="muted">Consumer projection lag</span><span>{lag === null ? 'Not measured' : lag.messages === null ? (lag.reason ?? 'Not measured') : `${lag.messages.toLocaleString()} messages awaiting projection`}</span></div>
        <div className="kv"><span className="muted">Stalled publish batches</span><span>{ingest === null ? 'Not measured' : stalled > 0 ? `${stalled} stalled` : 'None reported'}</span></div>
        <div className="kv"><span className="muted">Overall probe status</span><span><StatusTag status={data.overall === 'ok' ? 'healthy' : 'degraded'} word={data.overall} /></span></div>
      </div>
      <p className="small muted">Each value comes from the endpoint named beside it. “Not measured” means the API did not return it, not that it is zero.</p>
    </Panel>

    <div className="related-links small">
      <button className="link" onClick={onOpenOverview}>Activity and analytics detail</button>
      <span className="muted">·</span>
      <button className="link" onClick={onOpenQuarantine}>Rejected records</button>
      <span className="muted">·</span>
      <button className="link" onClick={onOpenQuality}>Data quality</button>
    </div>

    <details className="secondary">
      <summary>About these numbers</summary>
      <div className="secondary-body">
        <p className="small muted">“Now” counts records in the most recent recorded minute window from GET /metrics/windows and running adapters from GET /sources. Stored counts are not current throughput. A missing window stays “not measured”, never zero.</p>
        <p className="small muted">“Needs attention” lists failed sources and probe-derived degraded or failed components with the reason each recorded. Grey or unknown is not counted as failure. Absence of an item is not an all-clear.</p>
      </div>
    </details>
  </div>;
}
