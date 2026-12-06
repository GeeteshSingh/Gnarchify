import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Alert, DataState, Source } from './data';
import { fixtureData } from './data';
import { loadProjection } from './projection';
import type { Projection } from './projection';
import { loadAnomalies, loadClassification, loadUsgs, sources } from './observations';
import type { SourceId } from './observations';
import { loadReplay } from './replay';
import '../../design-system/tokens.css';
import './style.css';

type Page = 'Overview' | 'Source Inspector' | 'Alerts';
const pages: Page[] = ['Overview', 'Source Inspector', 'Alerts'];

function State({ value }: { value: string }) {
  const tone = value === 'DEGRADED' || value === 'WARNING' ? 'degraded' : 'unknown';
  return <span className={`state ${tone}`}><span aria-hidden="true">{tone === 'degraded' ? '▲' : '◇'}</span> {value}</span>;
}
const probeTone = (status: string) => {
  if (['readable', 'reachable', 'recent_ack', 'progressing', 'quiet'].includes(status)) return 'healthy';
  if (['degraded', 'retrying', 'rejected', 'unavailable'].includes(status)) return 'degraded';
  return 'unknown';
};
function ProbeChip({ status }: { status: string }) {
  const tone = probeTone(status);
  return <span className={`state ${tone}`}><span aria-hidden="true">{tone === 'healthy' ? '●' : tone === 'degraded' ? '▲' : '◇'}</span> {status.replaceAll('_', ' ')}</span>;
}
function Verdict({ source }: { source: Source }) {
  return <span className="verdict">{source.verdict} <span className="muted">{source.score === null ? 'score n/a' : `score ${source.score.toFixed(2)} · uncalibrated`}</span></span>;
}
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="panel"><h2>{title}</h2><div className="panel-body">{children}</div></section>;
}
function SourceList({ sources, open }: { sources: Source[]; open: (source: Source) => void }) {
  return <div className="source-list">{sources.map(source => <button className="source-row" key={source.id} onClick={() => open(source)}>
    <span><State value={source.state} /> <strong className="mono source-name">{source.id}</strong></span>
    <span className="register"><span className="pipe">▸ {source.transport}</span><span className="pulse" aria-label="Arrival data unavailable">— — — — —</span><Verdict source={source} /></span>
    <span className="muted mono">freshness {source.freshness} · {source.rate}</span>
  </button>)}</div>;
}
function AlertList({ alerts, open }: { alerts: Alert[]; open: (alert: Alert) => void }) {
  return <div>{alerts.map(alert => <button key={alert.id} className="alert-row" onClick={() => open(alert)}><State value={alert.severity} /><strong>{alert.name}</strong><span className="muted mono">{alert.source}</span></button>)}</div>;
}
function FixtureApp({ onExit }: { onExit: () => void }) {
  const [page, setPage] = useState<Page>('Overview');
  const [data, setData] = useState<DataState>(fixtureData);
  const [sourceId, setSourceId] = useState('wikimedia-recentchange');
  const [alertId, setAlertId] = useState('lag');
  const openSource = (source: Source) => { setSourceId(source.id); setPage('Source Inspector'); };
  const openAlert = (alert: Alert) => { setAlertId(alert.id); setPage('Alerts'); };
  const result = data.status === 'ready' ? data.data : null;
  const source = result?.sources.find(s => s.id === sourceId);
  const alert = result?.alerts.find(a => a.id === alertId);
  return <><a className="skip" href="#main">Skip to content</a><div className="fixture-banner">DEVELOPMENT FIXTURES · Static example data, not connected to a backend <button className="text-button" onClick={onExit}>Return to projection</button></div>
    <header><div className="brand"><span className="brand-mark">L</span> LiveLens <span className="brand-sub">/ stream observability</span></div><span className="header-status">◇ DEVELOPMENT MODE</span></header>
    <div className="shell"><nav aria-label="Primary"><div className="nav-label">WORKSPACE</div>{pages.map((item, index) => <button key={item} className={page === item ? 'active' : ''} aria-current={page === item ? 'page' : undefined} onClick={() => setPage(item)}><span aria-hidden="true">{['▦', '◫', '△'][index]}</span>{item}</button>)}<div className="nav-foot">FIXTURE DATA<br /><span>Backend not connected</span></div></nav>
      <main id="main" tabIndex={-1}><div className="page-heading"><div><p className="eyebrow">WORKSPACE / {page.toUpperCase()}</p><h1>{page}</h1><p className="subtitle">{page === 'Overview' ? 'Source health and workload at a glance.' : page === 'Source Inspector' ? 'Examine source transport and classification evidence.' : 'Review alert context and next steps.'}</p></div><span className="fixture-label">STATIC EXAMPLE</span></div>
      {data.status !== 'ready' ? <Panel title="Can the dashboard load?"><p role="status">{data.message}</p><button className="button" onClick={() => setData(fixtureData())}>Retry fixtures</button></Panel> : page === 'Overview' ? <>
        <section className="summary"><div><State value="DEGRADED" /> <strong>1 of 3 example sources degraded</strong><p>1 example alert · values are illustrative and do not update</p></div><button className="text-button" onClick={() => setPage('Alerts')}>Review alert →</button></section>
        <div className="metrics">{[['EVENTS / SECOND', '412', 'Example source rate'], ['P95 END-TO-END LAG', '2.4 s', 'Example threshold 2.0 s'], ['QUARANTINE RATE', '—', 'Not available in fixture'], ['FRESHNESS AGE', '3 s', 'Static example value']].map(([label, value, caption]) => <div className="metric" key={label}><span className="eyebrow">{label}</span><strong className="metric-value mono">{value}</strong><span className="muted">{caption}</span></div>)}</div>
        <div className="overview-grid"><Panel title="Which sources need attention?"><div className="panel-note">TRANSPORT → ARRIVAL → WORKLOAD VERDICT</div><SourceList sources={result!.sources} open={openSource} /></Panel><div className="stack"><Panel title="What needs attention?"><AlertList alerts={result!.alerts} open={openAlert} /></Panel><Panel title="What changed?"><p className="empty">No change history in this fixture.</p></Panel></div></div>
        <Panel title="How is end-to-end lag changing?"><p className="empty">No time-series data in this fixture.</p></Panel>
      </> : page === 'Source Inspector' ? <><div className="selector"><label htmlFor="source">Source</label><select id="source" value={sourceId} onChange={e => setSourceId(e.target.value)}>{result!.sources.map(s => <option key={s.id} value={s.id}>{s.id}</option>)}</select></div>{source && <><div className="source-header"><h2 className="mono">{source.id}</h2><State value={source.state} /><span className="pipe">▸ {source.transport}</span></div><div className="detail-grid"><div className="stack"><Panel title="What is the workload verdict?"><Verdict source={source} /><p className="muted">Heuristic score is uncalibrated; it is not a probability.</p><p className="empty">No verdict history in this fixture.</p></Panel><Panel title="What does arrival evidence show?"><p className="empty">No arrival buckets in this fixture.</p></Panel><Panel title="How is the source connected?"><dl><dt>Transport</dt><dd className="mono">{source.transport}</dd><dt>Last ingest</dt><dd className="mono">{source.freshness}</dd><dt>Connection details</dt><dd>Not available in fixture</dd></dl></Panel></div><div className="stack"><Panel title="How are throughput and lag changing?"><p className="empty">No time-series data in this fixture.</p></Panel><Panel title="What is the data quality?"><p className="empty">No quarantine details in this fixture.</p></Panel><Panel title="Where is the data in the pipeline?"><p className="empty">No offsets or lineage in this fixture.</p></Panel><Panel title="Have overrides been applied?"><p className="empty">No override history in this fixture.</p></Panel></div></div></>}</> : <div className="detail-grid"><Panel title="Which alerts fired?"><AlertList alerts={result!.alerts} open={openAlert} /></Panel><Panel title="What does this alert mean?">{alert && <><State value={alert.severity} /><h2 className="alert-title">{alert.name}</h2><p className="muted mono">{alert.source}</p><div className="facts">{[['OBSERVED', alert.observed], ['THRESHOLD', alert.threshold], ['WINDOW', alert.window]].map(([label, value]) => <div key={label}><span className="eyebrow">{label}</span><strong className="mono">{value}</strong></div>)}</div><h3>What changed?</h3><p className="empty">No transition history in this fixture.</p><h3>What to do</h3><p>Inspect the source and its lag when a backend is connected.</p><button className="button" onClick={() => { const found = result!.sources.find(s => s.id === alert.source); if (found) openSource(found); }}>Open source inspector</button><p className="muted">Acknowledgement is unavailable in development fixtures.</p></>}</Panel></div>}
      <footer>LiveLens · Development fixture · No data sent or fetched</footer></main></div></>;
}

type ProjectionState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' | 'stale'; data: Projection };

function useObservation<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [result, setResult] = useState<{ status: 'loading' | 'error' } | { status: 'ready'; data: T }>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let active = true;
    setResult({ status: 'loading' });
    load(controller.signal).then(data => { if (active) setResult({ status: 'ready', data }); }).catch(() => { if (active) setResult({ status: 'error' }); }).finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [key, retry]);
  return { result, retry: () => setRetry(n => n + 1) };
}
function SourcePicker({ source, setSource }: { source: SourceId; setSource: (source: SourceId) => void }) {
  return <div className="selector"><label htmlFor="api-source">Source</label><select id="api-source" value={source} onChange={e => setSource(e.target.value as SourceId)}>{sources.map(s => <option key={s} value={s}>{s}</option>)}</select></div>;
}
function ObservationState({ status, retry }: { status: 'loading' | 'error'; retry: () => void }) {
  return status === 'loading' ? <p role="status">Loading observation…</p> : <><p role="alert">Could not load this observation.</p><button className="button" onClick={retry}>Retry</button></>;
}
function UsgsStatus() {
  const { result, retry } = useObservation('usgs', loadUsgs);
  return <Panel title="What does local USGS poll accounting report?">{result.status !== 'ready' ? <ObservationState status={result.status} retry={retry} /> : <><p>Poll state: <strong>{result.data.status}</strong> · checked <span className="mono">{result.data.checkedAt}</span></p>{result.data.status === 'observed' && <dl><dt>Accounting counters since</dt><dd className="mono">{result.data.countersSince ?? 'unknown'}</dd><dt>In-flight batch unresolved</dt><dd>{result.data.inFlight ? 'Yes' : 'No'}</dd><dt>Attempts / completed</dt><dd className="mono">{result.data.attempts} / {result.data.completed}</dd><dt>Uncertain-loss batches</dt><dd className="mono">{result.data.uncertain}</dd><dt>Potential unacknowledged observations</dt><dd className="mono">{result.data.potential}</dd></dl>}<p className="muted">Local accounting only. Uncertain batches are not a count of lost events. The potential count is an upper bound only within observed failed batches; it excludes unseen upstream events and is not a bound on all loss. Historical loss and upstream completeness are unknown.</p><button className="button" onClick={retry}>Refresh USGS accounting</button></>}</Panel>;
}
function Inspector({ source }: { source: SourceId }) {
  const { result, retry } = useObservation(source, signal => loadClassification(source, signal));
  return <div className="stack"><Panel title="What is the instantaneous workload sample?">{result.status !== 'ready' ? <ObservationState status={result.status} retry={retry} /> : <><span className="verdict">{result.data.label} <span className="muted">{result.data.label === 'UNKNOWN' ? 'score n/a' : `score ${result.data.score.toFixed(2)} · uncalibrated`}</span></span><p className="muted">Instantaneous sample, not a stable verdict or source-health signal. Confidence is an uncalibrated heuristic, not a probability.</p><dl><dt>Reason</dt><dd className="mono">{result.data.reason}</dd><dt>Evaluated at</dt><dd className="mono">{result.data.evaluatedAt}</dd><dt>Sample size</dt><dd className="mono">{result.data.sampleSize} / 1000</dd></dl><p className="muted">Based on deduplicated Silver ingest timestamps. Deduplicated arrivals are not represented; no hysteresis or history is applied.</p><button className="button" onClick={retry}>Refresh classification</button></>}</Panel>{source === 'usgs.earthquake.summary' && <UsgsStatus />}</div>;
}
function Anomalies({ source }: { source: SourceId }) {
  const { result, retry } = useObservation(source, signal => loadAnomalies(source, signal));
  return <Panel title="Which observed windows were flagged?">{result.status !== 'ready' ? <ObservationState status={result.status} retry={retry} /> : <><p className="muted">Rolling MAD on observed windows; uncalibrated heuristic, not a probability. These are flags, not persisted alerts. Missing minutes are not zero; late events can change scores. Zero MAD and insufficient baseline are unscored.</p><p>Absolute-score threshold: <span className="mono">{result.data.threshold}</span> · prior observed windows: <span className="mono">{result.data.baselineMin}–{result.data.baselineLimit}</span></p>{result.data.windows.length === 0 ? <p className="empty">No observed windows to score.</p> : <div className="window-list" role="table" tabIndex={0} aria-label="Anomaly scores by observed window"><div className="window-row window-head" role="row"><span role="columnheader">EVENT MINUTE (UTC)</span><span role="columnheader">RESULT</span></div>{[...result.data.windows].reverse().map((row, index) => <div className="window-row mono" role="row" key={`${row.minute}-${index}`}><span role="cell">{row.minute} · count {row.count}</span><span role="cell">{row.status === 'scored' ? `${row.isAnomaly ? 'FLAGGED' : 'NOT FLAGGED'} · score ${row.score!.toFixed(2)}` : `UNSCORED · ${row.status.replaceAll('_', ' ')}`}</span></div>)}</div>}<p className="muted">Alert acknowledgement and alert history are not provided by this API.</p><button className="button" onClick={retry}>Refresh anomaly scores</button></>}</Panel>;
}
function ReplayApp({ onExit }: { onExit: () => void }) {
  const [page, setPage] = useState<Page>('Overview');
  const { result, retry } = useObservation('demo-replay', loadReplay);
  const replay = result.status === 'ready' ? result.data : null;
  return <><a className="skip" href="#main">Skip to content</a><div className="replay-banner">DEMO REPLAY · HISTORICAL · NOT LIVE {replay ? <>· recorded <span className="mono">{replay.recordedAt}</span></> : '· recording time unavailable'} <button className="text-button" onClick={onExit}>Return to projection</button></div>
    <header><div className="brand"><span className="brand-mark">L</span> LiveLens <span className="brand-sub">/ historical recording</span></div><span className="header-status">◇ REPLAY</span></header>
    <div className="shell"><nav aria-label="Primary"><div className="nav-label">REPLAY</div>{pages.map((item, index) => <button key={item} className={page === item ? 'active' : ''} aria-current={page === item ? 'page' : undefined} onClick={() => setPage(item)}><span aria-hidden="true">{['▦', '◫', '△'][index]}</span>{item}</button>)}</nav>
      <main id="main" tabIndex={-1}><div className="page-heading"><div><p className="eyebrow">HISTORICAL REPLAY / {page.toUpperCase()}</p><h1>{page}</h1><p className="subtitle">Recorded aggregates, not a current source connection.</p></div></div>
      {result.status !== 'ready' ? <Panel title="Can the replay artifacts load?">{result.status === 'loading' ? <p role="status">Loading and checking replay artifacts…</p> : <><p role="alert">Replay artifacts unavailable or their hash links do not match. No replay data is shown.</p><button className="button" onClick={retry}>Retry replay</button></>}</Panel> : <>
        <section className="summary"><div><strong>Recorded at <span className="mono">{result.data.recordedAt}</span></strong><p>Freshness is based on recording time, not the viewer clock. Hash links match; source authenticity is not established.</p></div></section>
        {page === 'Overview' ? <Panel title="What was recorded?"><p className="muted">Source: USGS earthquake summary · {result.data.attribution}</p><p>Historical event-time windows: <span className="mono">{result.data.windows.length}</span></p><p className="muted">Source completeness and replay beyond Kafka retention are not established.</p><p className="muted">Pipeline-run SHA-256: <span className="mono hash">{result.data.runHash}</span></p></Panel> : page === 'Source Inspector' ? <Panel title="What is known about this recorded source?"><p>Historical USGS earthquake summary; source liveness and workload classification are not present in these artifacts.</p><p>{result.data.attribution}</p></Panel> : <Panel title="Which recorded windows were flagged?"><p className="muted">Uncalibrated rolling MAD heuristic, not a probability or persisted alert. Missing minutes are not zero; zero MAD and insufficient baseline are unscored.</p><p>Absolute-score threshold: <span className="mono">{result.data.anomalies.threshold}</span> · prior observed windows: <span className="mono">{result.data.anomalies.baselineMin}–{result.data.anomalies.baselineLimit}</span></p>{result.data.anomalies.windows.length === 0 ? <p className="empty">No recorded windows.</p> : <div className="window-list" role="table" tabIndex={0} aria-label="Recorded anomaly scores"><div className="window-row window-head" role="row"><span role="columnheader">EVENT MINUTE (UTC)</span><span role="columnheader">RESULT</span></div>{[...result.data.anomalies.windows].reverse().map((row, i) => <div className="window-row mono" role="row" key={`${row.minute}-${i}`}><span role="cell">{row.minute} · count {row.count}</span><span role="cell">{row.status === 'scored' ? `${row.isAnomaly ? 'FLAGGED' : 'NOT FLAGGED'} · score ${row.score!.toFixed(2)}` : `UNSCORED · ${row.status.replaceAll('_', ' ')}`}</span></div>)}</div>}</Panel>}
      </>}<footer>Historical DEMO_REPLAY · Hashes do not authenticate source origin</footer></main></div></>;
}
function App() {
  const [fixture, setFixture] = useState(false);
  const [replayMode, setReplayMode] = useState(false);
  const [page, setPage] = useState<Page>('Overview');
  const [source, setSource] = useState<SourceId>('wikimedia.recentchange');
  const [state, setState] = useState<ProjectionState>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (fixture || replayMode) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    async function refresh() {
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const data = await loadProjection(controller.signal);
        if (!cancelled) setState({ status: 'ready', data });
      } catch {
        if (!cancelled) setState(previous => previous.status === 'ready' || previous.status === 'stale' ? { status: 'stale', data: previous.data } : { status: 'error', message: 'Could not load the local projection. Check that the backend is running and try again.' });
      } finally {
        clearTimeout(timeout);
        if (!cancelled) timer = setTimeout(refresh, 30000);
      }
    }
    void refresh();
    return () => { cancelled = true; clearTimeout(timer); controller?.abort(); };
  }, [fixture, replayMode, retry]);
  if (fixture) return <FixtureApp onExit={() => { setState({ status: 'loading' }); setFixture(false); }} />;
  if (replayMode) return <ReplayApp onExit={() => { setState({ status: 'loading' }); setReplayMode(false); }} />;
  const data = state.status === 'ready' || state.status === 'stale' ? state.data : null;
  return <><a className="skip" href="#main">Skip to content</a>
    <div className="fixture-banner">LOCAL PROJECTION · Mode: {data ? `${data.mode} (operator configured; not verified)` : 'unknown'} · Replay status unknown <button className="text-button" onClick={() => setFixture(true)}>Open development fixtures</button><button className="text-button" onClick={() => setReplayMode(true)}>Open historical replay</button></div>
    <header><div className="brand"><span className="brand-mark">L</span> LiveLens <span className="brand-sub">/ stream observability</span></div><span className="header-status">◇ PROJECTION ONLY</span></header>
    <div className="shell"><nav aria-label="Primary"><div className="nav-label">WORKSPACE</div>{pages.map((item, index) => <button key={item} className={page === item ? 'active' : ''} aria-current={page === item ? 'page' : undefined} onClick={() => setPage(item)}><span aria-hidden="true">{['▦', '◫', '△'][index]}</span>{item}</button>)}<div className="nav-foot">LOCAL PROJECTION<br /><span>API scope: projection only</span></div></nav>
      <main id="main" tabIndex={-1}><div className="page-heading"><div><p className="eyebrow">WORKSPACE / {page.toUpperCase()}</p><h1>{page}</h1><p className="subtitle">Phase B projection · source liveness and replay status unknown.</p></div></div>
      {state.status === 'loading' ? <Panel title="Can the projection load?"><p role="status">Loading projection…</p></Panel> : state.status === 'error' ? <Panel title="Can the projection load?"><p role="alert">{state.message}</p><button className="button" onClick={() => { setState({ status: 'loading' }); setRetry(n => n + 1); }}>Retry</button></Panel> : <>
        {state.status === 'stale' && <div className="summary" role="status"><strong>◇ STALE · Refresh failed; showing the last successful response.</strong><button className="button" onClick={() => setRetry(n => n + 1)}>Retry</button></div>}
        {page === 'Overview' ? <div className="overview">
          <div className="ov-pair">
            <section className="ov-card" aria-labelledby="ov-health">
              <p className="eyebrow" id="ov-health">OVERALL PROBE STATUS</p>
              <p className="ov-value"><ProbeChip status={data!.overall} /></p>
              <p className="muted">Recent acknowledgement, broker metadata and consumer error counters only. Process liveness and completeness are unknown.</p>
            </section>
            <section className="ov-card" aria-labelledby="ov-consumer">
              <p className="eyebrow" id="ov-consumer">CONSUMER LOOP</p>
              <p className="ov-value"><ProbeChip status={data!.consumer.status} /></p>
              <p className="muted">{data!.consumer.checkedAt === null ? 'No consumer counters recorded; this is unknown, not healthy.' : `Loop heartbeat ${data!.consumer.heartbeatAgeSeconds === null ? 'age unknown' : `${data!.consumer.heartbeatAgeSeconds} s ago`} · throttled errors ${data!.consumer.consecutiveErrors ?? 'unknown'}`}</p>
            </section>
          </div>
          <div className="ov-main">
            <Panel title="What did the component probes report?"><dl className="probe-list">{([['Projection', data!.projection], ['Broker metadata', data!.broker], ['Source acknowledgement', data!.source], ['Consumer loop', data!.consumer]] as const).map(([label, item]) => <React.Fragment key={label}><dt>{label}</dt><dd><ProbeChip status={item.status} /> <span className="muted mono">checked {item.checkedAt ?? 'not available'}{label === 'Source acknowledgement' && item.rejectedTotal !== null ? ` · rejected ${item.rejectedTotal}` : ''}</span></dd></React.Fragment>)}</dl><p className="muted">A ledger probe does not prove delivery; a quiet consumer is not proof of records arriving.</p></Panel>
            <Panel title="What are these numbers?"><dl className="probe-list"><dt>Recorded mode</dt><dd>{data!.mode} <span className="muted">(operator configured; not verified)</span></dd><dt>Replay status</dt><dd>unknown</dd><dt>Attribution</dt><dd>{data!.attribution}</dd></dl><p className="muted">No end-to-end delivery guarantee is established.</p></Panel>
          </div>
          <Panel title="How many events are in each minute?">{data!.windows.length === 0 ? <p className="empty">No minute windows in this projection.</p> : <div className="window-list" role="table" tabIndex={0} aria-label="Stored event counts by UTC minute"><div className="window-row window-head" role="row"><span role="columnheader">EVENT MINUTE (UTC)</span><span role="columnheader">COUNT</span></div>{data!.windows.map((window, index) => <div className="window-row mono" role="row" key={`${window.minute}-${index}`}><span role="cell">{window.minute}</span><span role="cell">{window.count}</span></div>)}</div>}<p className="muted">Source event-time minute counts, newest first: stored counts, not current throughput. Replay status is unknown.</p></Panel>
          <Panel title="What is not available from this API?"><ul className="limits"><li>Source liveness, transport health and workload verdicts on this screen.</li><li>Any claim that a recorded minute is still live traffic.</li></ul></Panel>
        </div> : <><SourcePicker source={source} setSource={setSource} />{page === 'Alerts' ? <Anomalies key={source} source={source} /> : <Inspector key={source} source={source} />}</>}
      </>}<footer>LiveLens · Local projection · Read-only API</footer></main></div></>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
